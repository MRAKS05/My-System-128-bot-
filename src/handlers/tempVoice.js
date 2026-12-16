const {
  ChannelType,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
} = require("discord.js");
const { TEMP_VOICE } = require("@root/config");
const { getSettings } = require("@schemas/Guild");
const Logger = require("@helpers/Logger");
const {
  getHubs,
  findHub,
  clampBitrate,
  getEmptyDelay,
  formatRoomName,
  getMaxBitrate,
} = require("@helpers/TempVoiceConfig");
const { loadRooms, getRoom, getRooms, saveRoom, createRoom, removeRoom } = require("@helpers/TempVoiceStore");
const { isLocked, isHidden, buildPanel, buildInfoEmbed } = require("@helpers/TempVoicePanel");

const cleanupTimers = new Map();
const panelRefreshTimers = new Map();
const creatingUsers = new Set();
const createCooldown = new Map();
const CREATE_COOLDOWN_MS = 5000;
const denialNoticeCooldown = new Map();
const DENIAL_NOTICE_COOLDOWN_MS = 10000;

const REGION_OPTIONS = [
  "auto",
  "us-east",
  "us-west",
  "eu-central",
  "eu-west",
  "singapore",
  "japan",
  "sydney",
  "brazil",
  "india",
];

/**
 * @param {import("discord.js").VoiceChannel} channel
 */
function getHumanMembers(channel) {
  return channel.members.filter((member) => !member.user.bot);
}

/**
 * @param {import("discord.js").Collection<string, import("discord.js").GuildMember>} members
 */
function getLongestMember(members) {
  return (
    Array.from(members.values())
      .filter((member) => !member.user.bot)
      .sort((a, b) => (a.voice?.joinedTimestamp ?? Infinity) - (b.voice?.joinedTimestamp ?? Infinity))[0] || null
  );
}

/**
 * @param {string} channelId
 */
function cancelCleanup(channelId) {
  const timer = cleanupTimers.get(channelId);
  if (timer) clearTimeout(timer);
  cleanupTimers.delete(channelId);
}

/**
 * @param {import("@src/structures").BotClient} client
 * @param {object} room
 * @param {object|null} hub
 */
function scheduleCleanup(client, room, hub) {
  cancelCleanup(room._id);
  const seconds = getEmptyDelay(hub?.empty_delay ?? TEMP_VOICE.EMPTY_DELAY);

  const timer = setTimeout(async () => {
    cleanupTimers.delete(room._id);
    try {
      const guild = client.guilds.cache.get(room.guild_id);
      if (!guild) {
        await removeRoom(room._id);
        return;
      }
      const channel =
        guild.channels.cache.get(room._id) ||
        (await guild.channels.fetch(room._id).catch(() => null));
      if (!channel) {
        await removeRoom(room._id);
        return;
      }
      if (getHumanMembers(channel).size > 0) return;
      await removeRoom(room._id);
      await channel.delete("Temporary voice room is empty").catch(() => {});
    } catch (ex) {
      Logger.error("tempVoice cleanup", ex);
    }
  }, seconds * 1000);

  if (typeof timer.unref === "function") timer.unref();
  cleanupTimers.set(room._id, timer);
}

/**
 * @param {import("@src/structures").BotClient} client
 * @param {object} room
 */
async function refreshPanel(client, room) {
  if (!room?._id) return null;
  const guild = client.guilds.cache.get(room.guild_id);
  if (!guild) return null;
  const channel = guild.channels.cache.get(room._id) || (await guild.channels.fetch(room._id).catch(() => null));
  if (!channel || channel.type !== ChannelType.GuildVoice) return null;

  const payload = buildPanel(room, channel);
  let panelMessage = null;

  if (room.panel_message_id) {
    panelMessage = await channel.messages.fetch(room.panel_message_id).catch(() => null);
  }

  if (panelMessage) {
    await panelMessage
      .edit({ ...payload, allowedMentions: { parse: [] } })
      .catch((ex) => {
        Logger.error("tempVoice panel edit", ex);
        return null;
      });
    return panelMessage;
  }

  const sent = await channel
    .send({
      ...payload,
      allowedMentions: room.owner_id ? { users: [room.owner_id] } : { parse: [] },
    })
    .catch((ex) => {
      Logger.error("tempVoice panel send", ex);
      return null;
    });
  if (sent) {
    room.panel_message_id = sent.id;
    await saveRoom(room).catch((ex) => Logger.error("tempVoice panel save", ex));
  }
  return sent;
}

/**
 * @param {import("@src/structures").BotClient} client
 * @param {string} channelId
 * @param {number} [delay]
 */
function schedulePanelRefresh(client, channelId, delay = 1200) {
  const old = panelRefreshTimers.get(channelId);
  if (old) clearTimeout(old);

  const timer = setTimeout(async () => {
    panelRefreshTimers.delete(channelId);
    const room = getRoom(channelId);
    if (!room) return;
    await refreshPanel(client, room).catch((ex) => Logger.error("tempVoice panel refresh", ex));
  }, delay);
  if (typeof timer.unref === "function") timer.unref();
  panelRefreshTimers.set(channelId, timer);
}

/**
 * @param {import("discord.js").VoiceChannel} channel
 * @param {string} memberId
 */
async function grantOwnerPermissions(channel, memberId) {
  if (!memberId) return;
  await channel.permissionOverwrites
    .edit(
      memberId,
      {
        ViewChannel: true,
        Connect: true,
        Speak: true,
        Stream: true,
        SendMessages: true,
        ReadMessageHistory: true,
        ManageChannels: true,
        MoveMembers: true,
        MuteMembers: true,
        DeafenMembers: true,
      },
      { reason: "Temporary voice room owner" }
    )
    .catch(() => {});
}

/**
 * @param {import("discord.js").VoiceChannel} channel
 * @param {string} memberId
 */
async function revokeOwnerPermissions(channel, memberId) {
  if (!memberId || memberId === channel.client.user.id) return;
  await channel.permissionOverwrites
    .edit(
      memberId,
      {
        ManageChannels: false,
        MoveMembers: false,
        MuteMembers: false,
        DeafenMembers: false,
      },
      { reason: "Temporary voice room ownership transferred" }
    )
    .catch(() => {});
}

/**
 * @param {object} room
 * @param {import("discord.js").VoiceChannel} channel
 * @param {string} newOwnerId
 */
async function setOwner(room, channel, newOwnerId) {
  const oldOwnerId = room.owner_id;
  if (oldOwnerId && oldOwnerId !== newOwnerId) await revokeOwnerPermissions(channel, oldOwnerId);
  room.owner_id = newOwnerId;
  room.owner_absent_at = null;
  await saveRoom(room).catch((ex) => Logger.error("tempVoice save owner", ex));
  await grantOwnerPermissions(channel, newOwnerId);
  await refreshPanel(channel.client, room).catch(() => {});
}

/**
 * Reason a member may not create a temporary room through a hub
 * @param {import("discord.js").GuildMember} member
 * @param {object} hub
 * @returns {string|null}
 */
function getCreateDenial(member, hub) {
  const blockedRoles = Array.isArray(hub.blocked_roles) ? hub.blocked_roles : [];
  if (blockedRoles.some((roleId) => member.roles.cache.has(roleId))) {
    return "You are not allowed to create temporary voice rooms here.";
  }

  if (hub.deny_timeout !== false && member.communicationDisabledUntilTimestamp > Date.now()) {
    return "You cannot create a temporary voice room while timed out.";
  }

  if (hub.deny_muted !== false && member.voice?.serverMute) {
    return "You cannot create a temporary voice room while server muted.";
  }

  const creatorRoles = Array.isArray(hub.creator_roles) ? hub.creator_roles : [];
  if (creatorRoles.length > 0 && !creatorRoles.some((roleId) => member.roles.cache.has(roleId))) {
    return "You need an allowed creator role to use this join-to-create channel.";
  }

  return null;
}

/**
 * Disconnect a member from the hub and optionally notify the hub text chat
 * @param {import("discord.js").GuildMember} member
 * @param {import("discord.js").VoiceChannel} hubChannel
 * @param {string} reason
 */
async function denyHubAccess(member, hubChannel, reason) {
  const key = `${member.guild.id}:${member.id}`;
  const now = Date.now();
  const canNotify = (denialNoticeCooldown.get(key) || 0) <= now;
  if (canNotify) denialNoticeCooldown.set(key, now + DENIAL_NOTICE_COOLDOWN_MS);

  await member.voice.disconnect(reason).catch(() => {});
  if (canNotify) await hubChannel.safeSend(reason, 8).catch(() => {});
}

/**
 * @param {import("discord.js").VoiceState} newState
 * @param {object} hub
 * @param {object} settings
 */
async function handleHubJoin(newState, hub, settings) {
  const member = newState.member;
  const hubChannel = newState.channel;
  if (!member || member.user.bot || !hubChannel) return;

  const guild = newState.guild;

  const me = guild.members.me;
  if (!me || !me.permissions.has(["ManageChannels", "MoveMembers"])) {
    Logger.warn("tempVoice: missing Manage Channels or Move Members permission");
    await hubChannel.safeSend("I need `Manage Channels` and `Move Members` to create rooms.", 8).catch(() => {});
    return;
  }

  const denial = getCreateDenial(member, hub);
  if (denial) {
    await denyHubAccess(member, hubChannel, denial);
    return;
  }

  if (creatingUsers.has(member.id)) return;
  if ((createCooldown.get(member.id) || 0) > Date.now()) return;

  const ownedRooms = getRooms(guild.id).filter((room) => room.owner_id === member.id);
  const liveOwned = [];
  for (const owned of ownedRooms) {
    const ownedChannel = guild.channels.cache.get(owned._id);
    if (ownedChannel && ownedChannel.type === ChannelType.GuildVoice) liveOwned.push(owned);
    else await removeRoom(owned._id).catch(() => {});
  }

  const maxRooms = Math.min(Math.max(Number(hub.max_rooms) || 1, 1), 5);
  if (liveOwned.length >= maxRooms && liveOwned.length > 0) {
    const existingChannel = guild.channels.cache.get(liveOwned[0]._id);
    await member.voice.setChannel(existingChannel, "Returning to temporary voice room").catch(() => {});
    cancelCleanup(liveOwned[0]._id);
    schedulePanelRefresh(guild.client, liveOwned[0]._id);
    return;
  }

  creatingUsers.add(member.id);
  try {
    const parentId = hub.category_id || hubChannel.parentId || null;
    const bitrate = clampBitrate(hub.default_bitrate, guild);
    const region = hub.default_region && hub.default_region !== "auto" ? hub.default_region : null;
    const limited = Math.min(Math.max(Number(hub.default_limit) || 0, 0), 99);

    const channelOptions = {
      name: formatRoomName(hub.name_template, member),
      type: ChannelType.GuildVoice,
      parent: parentId,
      userLimit: limited,
      bitrate,
      reason: `Temporary voice room for ${member.user.tag}`,
      permissionOverwrites: [
        {
          id: guild.id,
          allow: ["ViewChannel", "Connect", "Speak", "SendMessages", "ReadMessageHistory", "UseExternalEmojis"],
        },
        {
          id: member.id,
          allow: [
            "ViewChannel",
            "Connect",
            "Speak",
            "Stream",
            "SendMessages",
            "ReadMessageHistory",
            "ManageChannels",
            "MoveMembers",
            "MuteMembers",
            "DeafenMembers",
          ],
        },
        {
          id: guild.members.me.id,
          allow: [
            "ViewChannel",
            "Connect",
            "SendMessages",
            "EmbedLinks",
            "ReadMessageHistory",
            "ManageChannels",
            "MoveMembers",
            "MuteMembers",
            "DeafenMembers",
          ],
        },
      ],
    };
    if (region) channelOptions.rtcRegion = region;

    let channel;
    try {
      channel = await guild.channels.create(channelOptions);
    } catch (ex) {
      if (channelOptions.rtcRegion) {
        delete channelOptions.rtcRegion;
        channel = await guild.channels.create(channelOptions);
      } else {
        throw ex;
      }
    }

    const room = {
      _id: channel.id,
      guild_id: guild.id,
      hub_id: hub.channel_id,
      owner_id: member.id,
      panel_message_id: null,
      name: channel.name,
      locked: false,
      hidden: false,
      limit: limited,
      bitrate: channel.bitrate || bitrate,
      region: channel.rtcRegion || region || "auto",
      trusted_users: [],
      blocked_users: [],
      created_at: new Date(),
      owner_absent_at: null,
    };
    await createRoom(room);
    createCooldown.set(member.id, Date.now() + CREATE_COOLDOWN_MS);

    await member.voice.setChannel(channel, "Temporary voice room created").catch(() => {});
    await refreshPanel(guild.client, room).catch(() => {});

    if (getHumanMembers(channel).size === 0) {
      const activeHub = findHub(settings, room.hub_id);
      scheduleCleanup(guild.client, room, activeHub);
    }
  } catch (ex) {
    Logger.error("tempVoice create", ex);
    await newState.channel?.safeSend("Failed to create your temporary voice room.", 8).catch(() => {});
  } finally {
    creatingUsers.delete(member.id);
  }
}

/**
 * @param {import("discord.js").VoiceState} oldState
 * @param {import("discord.js").VoiceState} newState
 * @param {object} room
 * @param {object} settings
 */
async function handleRoomLeave(oldState, newState, room, settings) {
  const channel = oldState.channel;
  const guild = oldState.guild;
  if (!channel || !guild) return;

  const leaverId = oldState.id || oldState.member?.id;
  const remaining = channel.members.filter((member) => !member.user.bot && member.id !== leaverId);
  const hub = findHub(settings, room.hub_id);

  if (remaining.size === 0) {
    scheduleCleanup(guild.client, room, hub);
    return;
  }

  if (leaverId && room.owner_id === leaverId) {
    const mode = String(hub?.owner_leave || "TRANSFER").toUpperCase();

    if (mode === "DELETE") {
      scheduleCleanup(guild.client, room, hub);
      return;
    }

    if (mode === "CLAIM") {
      const oldOwner = room.owner_id;
      await revokeOwnerPermissions(channel, oldOwner);
      room.owner_id = null;
      room.owner_absent_at = new Date();
      await saveRoom(room).catch((ex) => Logger.error("tempVoice release owner", ex));
      await refreshPanel(guild.client, room).catch(() => {});
      return;
    }

    const nextOwner = getLongestMember(remaining);
    if (nextOwner) {
      await setOwner(room, channel, nextOwner.id);
      return;
    }
  }

  schedulePanelRefresh(guild.client, room._id);
}

/**
 * @param {import("discord.js").VoiceState} oldState
 * @param {import("discord.js").VoiceState} newState
 */
async function handleVoiceStateUpdate(oldState, newState) {
  if (!TEMP_VOICE.ENABLED) return;

  try {
    const guild = newState.guild || oldState.guild;
    if (!guild) return;

    const settings = await getSettings(guild);
    const hubs = getHubs(settings);

    if (newState.channelId && oldState.channelId !== newState.channelId) {
      const hub = hubs.find((item) => item.channel_id === newState.channelId);
      if (hub) await handleHubJoin(newState, hub, settings);
    }

    if (oldState.channelId && oldState.channelId !== newState.channelId) {
      const leftRoom = getRoom(oldState.channelId);
      if (leftRoom) await handleRoomLeave(oldState, newState, leftRoom, settings);
    }

    if (newState.channelId && oldState.channelId !== newState.channelId) {
      const joinedRoom = getRoom(newState.channelId);
      if (joinedRoom) {
        cancelCleanup(joinedRoom._id);
        schedulePanelRefresh(guild.client, joinedRoom._id);
      }
    }
  } catch (ex) {
    Logger.error("tempVoice voiceStateUpdate", ex);
  }
}

/**
 * @param {import("discord.js").VoiceChannel} oldChannel
 * @param {import("discord.js").VoiceChannel} newChannel
 */
async function handleChannelUpdate(oldChannel, newChannel) {
  if (!TEMP_VOICE.ENABLED) return;
  if (!newChannel || newChannel.type !== ChannelType.GuildVoice) return;
  const room = getRoom(newChannel.id);
  if (!room) return;

  const changed =
    oldChannel.name !== newChannel.name ||
    oldChannel.userLimit !== newChannel.userLimit ||
    oldChannel.bitrate !== newChannel.bitrate ||
    (oldChannel.rtcRegion || null) !== (newChannel.rtcRegion || null);
  if (!changed) return;

  room.name = newChannel.name;
  room.limit = newChannel.userLimit;
  room.bitrate = newChannel.bitrate;
  room.region = newChannel.rtcRegion || "auto";
  await saveRoom(room).catch((ex) => Logger.error("tempVoice channel update save", ex));
  schedulePanelRefresh(newChannel.client, newChannel.id);
}

/**
 * @param {import("discord.js").GuildChannel} channel
 */
async function handleChannelDelete(channel) {
  if (!TEMP_VOICE.ENABLED) return;
  if (channel.type !== ChannelType.GuildVoice) return;
  cancelCleanup(channel.id);
  const timer = panelRefreshTimers.get(channel.id);
  if (timer) clearTimeout(timer);
  panelRefreshTimers.delete(channel.id);
  if (getRoom(channel.id)) await removeRoom(channel.id).catch(() => {});
}

/**
 * @param {import("@src/structures").BotClient} client
 */
async function reconcile(client) {
  if (!TEMP_VOICE.ENABLED) return;

  try {
    const rooms = await loadRooms();
    for (const room of rooms) {
      const guild = client.guilds.cache.get(room.guild_id);
      if (!guild) {
        await removeRoom(room._id).catch(() => {});
        continue;
      }
      const channel =
        guild.channels.cache.get(room._id) || (await guild.channels.fetch(room._id).catch(() => null));
      if (!channel || channel.type !== ChannelType.GuildVoice) {
        await removeRoom(room._id).catch(() => {});
        continue;
      }

      const settings = await getSettings(guild);
      const hub = findHub(settings, room.hub_id);

      if (getHumanMembers(channel).size === 0) {
        scheduleCleanup(guild.client, room, hub);
        continue;
      }

      if (room.owner_id && channel.members.has(room.owner_id)) {
        await grantOwnerPermissions(channel, room.owner_id);
      } else if (room.owner_id) {
        const mode = String(hub?.owner_leave || "TRANSFER").toUpperCase();
        if (mode === "DELETE") {
          scheduleCleanup(guild.client, room, hub);
          continue;
        }
        if (mode === "TRANSFER") {
          const nextOwner = getLongestMember(channel.members);
          if (nextOwner) {
            await setOwner(room, channel, nextOwner.id).catch(() => {});
            continue;
          }
          scheduleCleanup(guild.client, room, hub);
          continue;
        }
        const oldOwner = room.owner_id;
        await revokeOwnerPermissions(channel, oldOwner);
        room.owner_id = null;
        room.owner_absent_at = new Date();
        await saveRoom(room).catch(() => {});
      }

      await refreshPanel(guild.client, room).catch(() => {});
    }
  } catch (ex) {
    Logger.error("tempVoice reconcile", ex);
  }
}

/**
 * @returns {Array<{label: string, value: string, emoji: string}>}
 */
function limitOptions() {
  return [
    { label: "No limit", value: "0", emoji: "♾️" },
    { label: "2 members", value: "2", emoji: "👥" },
    { label: "3 members", value: "3", emoji: "👥" },
    { label: "5 members", value: "5", emoji: "👥" },
    { label: "10 members", value: "10", emoji: "👥" },
    { label: "15 members", value: "15", emoji: "👥" },
    { label: "20 members", value: "20", emoji: "👥" },
    { label: "25 members", value: "25", emoji: "👥" },
    { label: "50 members", value: "50", emoji: "👥" },
    { label: "99 members", value: "99", emoji: "👥" },
  ];
}

/**
 * @param {import("discord.js").Guild} guild
 */
function bitrateOptions(guild) {
  const max = getMaxBitrate(guild);
  return [8000, 16000, 32000, 64000, 96000, 128000, 192000, 256000, 384000]
    .filter((value) => value <= max)
    .map((value) => ({
      label: `${value / 1000} kbps`,
      value: String(value),
      emoji: "🎚️",
    }));
}

/**
 * @param {import("discord.js").Interaction} interaction
 */
function isManager(interaction, room, hub) {
  const member = interaction.guild?.members?.cache?.get(interaction.user?.id) || interaction.member;
  if (!member) return false;
  if (room.owner_id && member.id === room.owner_id) return true;
  if (member.permissions?.has?.("ManageGuild")) return true;
  const roles = member.roles?.cache;
  if (roles && Array.isArray(hub?.manager_roles) && hub.manager_roles.some((roleId) => roles.has(roleId))) {
    return true;
  }
  return false;
}

/**
 * @param {import("discord.js").Interaction} interaction
 * @param {string} content
 */
function safeEphemeral(interaction, content) {
  if (interaction.deferred || interaction.replied) {
    return interaction.editReply({ content, embeds: [], components: [] }).catch(() => {});
  }
  return interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
}

/**
 * @param {import("discord.js").Interaction} interaction
 */
async function ensureDeferred(interaction) {
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  }
}

/**
 * @param {import("discord.js").Interaction} interaction
 * @param {string} channelId
 */
async function getContext(interaction, channelId) {
  const room = getRoom(channelId);
  if (!room) return { error: "This temporary room is no longer tracked." };

  const channel =
    interaction.guild.channels.cache.get(channelId) ||
    (await interaction.guild.channels.fetch(channelId).catch(() => null));
  if (!channel || channel.type !== ChannelType.GuildVoice) {
    await removeRoom(channelId).catch(() => {});
    return { error: "This temporary room channel no longer exists." };
  }

  const settings = await getSettings(interaction.guild);
  const hub = findHub(settings, room.hub_id);
  return { room, channel, settings, hub };
}

/**
 * @param {import("discord.js").Interaction} interaction
 */
async function handleInteraction(interaction) {
  const parts = interaction.customId.split(":");
  const action = parts[1];
  const channelId = parts[2];
  if (!action || !channelId) return;

  const ctx = await getContext(interaction, channelId);
  if (ctx.error) return safeEphemeral(interaction, ctx.error);
  const { room, channel, hub } = ctx;

  try {
    if (interaction.isModalSubmit()) return await handleModal(interaction, action, room, channel, hub);
    if (interaction.isButton()) return await handleButton(interaction, action, room, channel, hub);
    if (interaction.isStringSelectMenu()) return await handleStringSelect(interaction, action, room, channel, hub);
    if (interaction.isUserSelectMenu()) return await handleUserSelect(interaction, action, room, channel, hub);
  } catch (ex) {
    Logger.error("tempVoice interaction", ex);
    await safeEphemeral(interaction, "Something went wrong while updating your room.");
  }
}

/**
 * @param {import("discord.js").ModalSubmitInteraction} interaction
 */
async function handleModal(interaction, action, room, channel, hub) {
  if (action !== "modal-rename") return;
  if (!isManager(interaction, room, hub)) {
    return safeEphemeral(interaction, "Only the room owner or a manager can rename this room.");
  }

  const raw = interaction.fields.getTextInputValue("name").trim().replace(/\s+/g, " ");
  if (!raw) return safeEphemeral(interaction, "Please provide a room name.");
  const name = raw.slice(0, 100);

  await channel.setName(name, "Temporary voice room renamed");
  room.name = name;
  await saveRoom(room).catch(() => {});
  await refreshPanel(channel.client, room);

  return safeEphemeral(interaction, `Room renamed to **${name}**.`);
}

/**
 * @param {import("discord.js").ButtonInteraction} interaction
 */
async function handleButton(interaction, action, room, channel, hub) {
  if (action === "rename") {
    if (!isManager(interaction, room, hub)) {
      return safeEphemeral(interaction, "Only the room owner or a manager can rename this room.");
    }
    const modal = new ModalBuilder().setCustomId(`tv:modal-rename:${channel.id}`).setTitle("Rename voice room");
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("name")
          .setLabel("Room name")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100)
          .setValue(channel.name.slice(0, 100))
      )
    );
    return interaction.showModal(modal);
  }

  if (!isManager(interaction, room, hub)) {
    return safeEphemeral(interaction, "Only the room owner or a manager can use these controls.");
  }

  if (action === "limit") {
    await ensureDeferred(interaction);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`tv:limit-select:${channel.id}`)
      .setPlaceholder("Choose a user limit")
      .addOptions(limitOptions());
    await interaction.editReply({
      content: "Choose how many members can be in this room.",
      components: [new ActionRowBuilder().addComponents(menu)],
    });
    return;
  }

  if (action === "bitrate") {
    await ensureDeferred(interaction);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`tv:bitrate-select:${channel.id}`)
      .setPlaceholder("Choose audio quality")
      .addOptions(bitrateOptions(channel.guild));
    await interaction.editReply({
      content: "Choose the voice channel bitrate.",
      components: [new ActionRowBuilder().addComponents(menu)],
    });
    return;
  }

  if (["kick", "permit", "transfer"].includes(action)) {
    await ensureDeferred(interaction);
    const menu = new UserSelectMenuBuilder()
      .setCustomId(`tv:${action}-select:${channel.id}`)
      .setPlaceholder(
        action === "kick"
          ? "Choose a member to kick"
          : action === "permit"
          ? "Choose a member to permit"
          : "Choose the new owner"
      )
      .setMinValues(1)
      .setMaxValues(1);
    await interaction.editReply({
      content:
        action === "kick"
          ? "Select the member to remove from this room."
          : action === "permit"
          ? "Select the member who can join this room."
          : "Select who should become the room owner.",
      components: [new ActionRowBuilder().addComponents(menu)],
    });
    return;
  }

  if (action === "delete") {
    await ensureDeferred(interaction);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`tv:delete-confirm:${channel.id}`)
        .setLabel("Confirm delete")
        .setEmoji("🗑️")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`tv:delete-cancel:${channel.id}`)
        .setLabel("Cancel")
        .setStyle(ButtonStyle.Secondary)
    );
    await interaction.editReply({
      content: "Delete this temporary voice room and its panel?",
      components: [row],
    });
    return;
  }

  await ensureDeferred(interaction);

  if (action === "lock") {
    const hidden = isHidden(channel);
    const locked = hidden ? Boolean(room.locked) : isLocked(channel);
    await channel.permissionOverwrites.edit(channel.guild.id, { Connect: !locked }, { reason: "Temporary voice lock toggle" });
    room.locked = !locked;
    await saveRoom(room).catch(() => {});
    await refreshPanel(channel.client, room);
    return interaction.editReply({ content: locked ? "Room unlocked." : "Room locked." });
  }

  if (action === "hide") {
    const hidden = isHidden(channel);
    if (hidden) {
      const locked = Boolean(room.locked);
      await channel.permissionOverwrites.edit(
        channel.guild.id,
        { ViewChannel: true, Connect: !locked },
        { reason: "Temporary voice visibility toggle" }
      );
      room.hidden = false;
    } else {
      room.locked = isLocked(channel);
      await channel.permissionOverwrites.edit(
        channel.guild.id,
        { ViewChannel: false, Connect: false },
        { reason: "Temporary voice visibility toggle" }
      );
      room.hidden = true;
    }
    await saveRoom(room).catch(() => {});
    await refreshPanel(channel.client, room);
    return interaction.editReply({ content: hidden ? "Room is now visible." : "Room is now hidden." });
  }

  if (action === "delete-confirm") {
    await interaction.editReply({ content: "Deleting temporary voice room..." });
    await removeRoom(channel.id).catch(() => {});
    cancelCleanup(channel.id);
    await channel.delete("Temporary voice room deleted by owner").catch(() => {});
    return;
  }

  if (action === "delete-cancel") {
    return interaction.editReply({ content: "Deletion cancelled." });
  }

  if (action === "refresh") {
    await refreshPanel(channel.client, room);
    return interaction.editReply({ content: "Panel refreshed." });
  }

  if (action === "claim") {
    if (!channel.members.has(interaction.user.id)) {
      return interaction.editReply({ content: "You need to be in the room to claim it." });
    }
    if (room.owner_id && channel.members.has(room.owner_id)) {
      return interaction.editReply({ content: "The current owner is still in the room." });
    }
    await setOwner(room, channel, interaction.user.id);
    return interaction.editReply({ content: `You are now the owner of **${channel.name}**.` });
  }

  return interaction.editReply({ content: "Unknown control." });
}

/**
 * @param {import("discord.js").StringSelectMenuInteraction} interaction
 */
async function handleStringSelect(interaction, action, room, channel, hub) {
  if (action === "more") {
    const value = interaction.values[0];
    const manager = isManager(interaction, room, hub);

    if (value === "info") {
      await ensureDeferred(interaction);
      return interaction.editReply({ embeds: [buildInfoEmbed(room, channel)], components: [] });
    }

    if (value === "claim") {
      await ensureDeferred(interaction);
      if (!channel.members.has(interaction.user.id)) {
        return interaction.editReply({ content: "You need to be in the room to claim it." });
      }
      if (room.owner_id && channel.members.has(room.owner_id)) {
        return interaction.editReply({ content: "The current owner is still in the room." });
      }
      await setOwner(room, channel, interaction.user.id);
      return interaction.editReply({ content: `You are now the owner of **${channel.name}**.` });
    }

    if (!manager) {
      return safeEphemeral(interaction, "Only the room owner or a manager can use these controls.");
    }

    await ensureDeferred(interaction);

    if (value === "block") {
      const menu = new UserSelectMenuBuilder()
        .setCustomId(`tv:block-select:${channel.id}`)
        .setPlaceholder("Choose a member to block")
        .setMinValues(1)
        .setMaxValues(1);
      return interaction.editReply({
        content: "Select the member to block from this room.",
        components: [new ActionRowBuilder().addComponents(menu)],
      });
    }

    if (value === "unblock") {
      const menu = new UserSelectMenuBuilder()
        .setCustomId(`tv:unblock-select:${channel.id}`)
        .setPlaceholder("Choose a member to unblock")
        .setMinValues(1)
        .setMaxValues(1);
      return interaction.editReply({
        content: "Select the member to unblock.",
        components: [new ActionRowBuilder().addComponents(menu)],
      });
    }

    if (value === "region") {
      const menu = new StringSelectMenuBuilder()
        .setCustomId(`tv:region-select:${channel.id}`)
        .setPlaceholder("Choose voice region")
        .addOptions(
          REGION_OPTIONS.map((region) => ({
            label: region === "auto" ? "Automatic" : region,
            value: region,
            emoji: region === "auto" ? "🌐" : "📍",
          }))
        );
      return interaction.editReply({
        content: "Choose the voice region.",
        components: [new ActionRowBuilder().addComponents(menu)],
      });
    }

    if (value === "refresh") {
      await refreshPanel(channel.client, room);
      return interaction.editReply({ content: "Panel refreshed." });
    }

    return interaction.editReply({ content: "Unknown control." });
  }

  if (!isManager(interaction, room, hub)) {
    return safeEphemeral(interaction, "Only the room owner or a manager can use these controls.");
  }

  await ensureDeferred(interaction);

  if (action === "limit-select") {
    const limit = Math.min(Math.max(Number(interaction.values[0]) || 0, 0), 99);
    await channel.setUserLimit(limit, "Temporary voice room limit");
    room.limit = limit;
    await saveRoom(room).catch(() => {});
    await refreshPanel(channel.client, room);
    return interaction.editReply({
      content: limit === 0 ? "Room limit removed (unlimited)." : `Room limit set to **${limit}** members.`,
    });
  }

  if (action === "bitrate-select") {
    const bitrate = clampBitrate(interaction.values[0], channel.guild);
    await channel.setBitrate(bitrate, "Temporary voice room bitrate");
    room.bitrate = bitrate;
    await saveRoom(room).catch(() => {});
    await refreshPanel(channel.client, room);
    return interaction.editReply({ content: `Bitrate set to **${bitrate / 1000} kbps**.` });
  }

  if (action === "region-select") {
    const region = interaction.values[0];
    try {
      await channel.edit({ rtcRegion: region === "auto" ? null : region }, "Temporary voice room region");
    } catch {
      return interaction.editReply({ content: "That voice region is not available on this server." });
    }
    room.region = region;
    await saveRoom(room).catch(() => {});
    await refreshPanel(channel.client, room);
    return interaction.editReply({
      content: region === "auto" ? "Voice region set to automatic." : `Voice region set to **${region}**.`,
    });
  }

  return interaction.editReply({ content: "Unknown control." });
}

/**
 * @param {import("discord.js").UserSelectMenuInteraction} interaction
 */
async function handleUserSelect(interaction, action, room, channel, hub) {
  if (!isManager(interaction, room, hub)) {
    return safeEphemeral(interaction, "Only the room owner or a manager can use these controls.");
  }
  await ensureDeferred(interaction);

  const targetId = interaction.values[0];
  const target =
    interaction.guild.members.cache.get(targetId) ||
    (await interaction.guild.members.fetch(targetId).catch(() => null));

  if (action === "kick-select") {
    if (!target || target.voice?.channelId !== channel.id) {
      return interaction.editReply({ content: "That member is not in this voice room." });
    }
    if (target.id === interaction.user.id) {
      return interaction.editReply({ content: "You cannot kick yourself from your own room." });
    }
    await target.voice.disconnect("Removed from temporary voice room").catch(() => {});
    return interaction.editReply({ content: `Removed **${target.displayName}** from the room.` });
  }

  if (!target) return interaction.editReply({ content: "Could not find that member." });

  if (action === "permit-select") {
    await channel.permissionOverwrites.edit(
      target.id,
      {
        ViewChannel: true,
        Connect: true,
        Speak: true,
        SendMessages: true,
        ReadMessageHistory: true,
      },
      { reason: "Temporary voice room permit" }
    );
    room.trusted_users = Array.from(new Set([...(room.trusted_users || []), target.id]));
    room.blocked_users = (room.blocked_users || []).filter((id) => id !== target.id);
    await saveRoom(room).catch(() => {});
    await refreshPanel(channel.client, room);
    return interaction.editReply({ content: `**${target.displayName}** can now join this room.` });
  }

  if (action === "transfer-select") {
    if (!channel.members.has(target.id)) {
      return interaction.editReply({ content: "The new owner must be inside this voice room." });
    }
    if (target.id === room.owner_id) {
      return interaction.editReply({ content: "That member is already the room owner." });
    }
    await setOwner(room, channel, target.id);
    return interaction.editReply({ content: `**${target.displayName}** is now the room owner.` });
  }

  if (action === "block-select") {
    await channel.permissionOverwrites.edit(
      target.id,
      { ViewChannel: false, Connect: false },
      { reason: "Temporary voice room block" }
    );
    room.blocked_users = Array.from(new Set([...(room.blocked_users || []), target.id]));
    room.trusted_users = (room.trusted_users || []).filter((id) => id !== target.id);
    await saveRoom(room).catch(() => {});
    if (target.voice?.channelId === channel.id) {
      await target.voice.disconnect("Blocked from temporary voice room").catch(() => {});
    }
    await refreshPanel(channel.client, room);
    return interaction.editReply({ content: `**${target.displayName}** is now blocked from this room.` });
  }

  if (action === "unblock-select") {
    await channel.permissionOverwrites.delete(target.id, "Temporary voice room unblock").catch(() => {});
    room.blocked_users = (room.blocked_users || []).filter((id) => id !== target.id);
    await saveRoom(room).catch(() => {});
    await refreshPanel(channel.client, room);
    return interaction.editReply({ content: `**${target.displayName}** is no longer blocked.` });
  }

  return interaction.editReply({ content: "Unknown control." });
}

module.exports = {
  handleVoiceStateUpdate,
  handleInteraction,
  handleChannelUpdate,
  handleChannelDelete,
  reconcile,
};
