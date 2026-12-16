const { ApplicationCommandOptionType, ChannelType } = require("discord.js");
const { TEMP_VOICE } = require("@root/config");
const {
  getHubs,
  ensureHubs,
  findHub,
  getMaxBitrate,
  getEmptyDelay,
  formatChannel,
  formatRoles,
  buildStatusEmbed,
} = require("@helpers/TempVoiceConfig");

const OWNER_LEAVE_MODES = ["TRANSFER", "CLAIM", "DELETE"];
const DEFAULT_KEYS = [
  "name",
  "limit",
  "bitrate",
  "region",
  "empty-delay",
  "max-rooms",
  "owner-leave",
  "deny-timeout",
  "deny-muted",
];
const ACCESS_TYPES = ["creator", "manager", "blocked"];
const TOGGLE_ON = ["on", "true", "yes", "enable", "enabled"];
const TOGGLE_OFF = ["off", "false", "no", "disable", "disabled"];

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "tempvoice",
  description: "configure join-to-create temporary voice rooms",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    aliases: ["tv"],
    usage: "<setup|access|defaults|remove|list|status|reset>",
    minArgsCount: 1,
    subcommands: [
      {
        trigger: "setup <#voice-channel> [category] [creator-role] [manager-role]",
        description: "create or update a join-to-create hub",
      },
      {
        trigger: "access <#voice-channel> <creator|manager|blocked> <add|remove|clear> [role]",
        description: "control which roles can create or manage temporary rooms, or are blocked from creating them",
      },
      {
        trigger: "defaults <#voice-channel> <name|limit|bitrate|region|empty-delay|max-rooms|owner-leave> <value>",
        description: "change the defaults for a hub",
      },
      { trigger: "remove <#voice-channel>", description: "remove a hub from the configuration" },
      { trigger: "list", description: "list every configured hub" },
      { trigger: "status [<#voice-channel>]", description: "show detailed hub configuration" },
      { trigger: "reset", description: "remove every temporary voice hub" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "setup",
        description: "create or update a join-to-create hub",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "category",
            description: "where new rooms should be created (default: hub category)",
            type: ApplicationCommandOptionType.Channel,
            required: false,
            channelTypes: [ChannelType.GuildCategory],
          },
          {
            name: "creator_role",
            description: "role allowed to create rooms (default: everyone)",
            type: ApplicationCommandOptionType.Role,
            required: false,
          },
          {
            name: "manager_role",
            description: "role allowed to manage every temporary room",
            type: ApplicationCommandOptionType.Role,
            required: false,
          },
          {
            name: "name_template",
            description: "default room name, supports {user}, {nickname}, {number}",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
          {
            name: "limit",
            description: "default user limit (0 = unlimited)",
            type: ApplicationCommandOptionType.Integer,
            required: false,
            minValue: 0,
            maxValue: 99,
          },
          {
            name: "bitrate",
            description: "default bitrate in kbps",
            type: ApplicationCommandOptionType.Integer,
            required: false,
            minValue: 8,
            maxValue: 384,
          },
        ],
      },
      {
        name: "access-creator-add",
        description: "allow a role to create temporary rooms",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "role",
            description: "the role to allow",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "access-creator-remove",
        description: "remove a role from the creator list",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "role",
            description: "the role to remove",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "access-creator-clear",
        description: "allow everyone to create temporary rooms",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
        ],
      },
      {
        name: "access-manager-add",
        description: "allow a role to manage every temporary room",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "role",
            description: "the role to allow",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "access-manager-remove",
        description: "remove a role from the manager list",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "role",
            description: "the role to remove",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "access-manager-clear",
        description: "remove every manager role",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
        ],
      },
      {
        name: "access-blocked-add",
        description: "block a role from creating temporary rooms",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "role",
            description: "the role to block",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "access-blocked-remove",
        description: "remove a role from the blocked list",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "role",
            description: "the role to unblock",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "access-blocked-clear",
        description: "clear every blocked role",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
        ],
      },
      {
        name: "defaults-name",
        description: "set the default room name template",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "value",
            description: "template using {user}, {nickname} or {number}",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "defaults-limit",
        description: "set the default user limit",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "value",
            description: "0 = unlimited, max 99",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 0,
            maxValue: 99,
          },
        ],
      },
      {
        name: "defaults-bitrate",
        description: "set the default bitrate",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "value",
            description: "bitrate in kbps",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 8,
            maxValue: 384,
          },
        ],
      },
      {
        name: "defaults-region",
        description: "set the default voice region",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "value",
            description: "region id or auto",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "defaults-empty-delay",
        description: "set how long an empty room survives",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "value",
            description: "seconds (0-2)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 0,
            maxValue: 2,
          },
        ],
      },
      {
        name: "defaults-max-rooms",
        description: "set how many rooms a user may own",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "value",
            description: "1-5 rooms",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 1,
            maxValue: 5,
          },
        ],
      },
      {
        name: "defaults-owner-leave",
        description: "set what happens when the owner leaves",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "value",
            description: "ownership behaviour",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: OWNER_LEAVE_MODES.map((mode) => ({ name: mode.toLowerCase(), value: mode })),
          },
        ],
      },
      {
        name: "defaults-deny-timeout",
        description: "disconnect timed-out members from the hub",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "value",
            description: "on or off",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: [
              { name: "on", value: "on" },
              { name: "off", value: "off" },
            ],
          },
        ],
      },
      {
        name: "defaults-deny-muted",
        description: "disconnect server-muted members from the hub",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
          {
            name: "value",
            description: "on or off",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: [
              { name: "on", value: "on" },
              { name: "off", value: "off" },
            ],
          },
        ],
      },
      {
        name: "remove",
        description: "remove a hub from the configuration",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "the join-to-create voice channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildVoice],
          },
        ],
      },
      {
        name: "list",
        description: "list every configured hub",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "status",
        description: "show detailed hub configuration",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "hub",
            description: "only show this hub",
            type: ApplicationCommandOptionType.Channel,
            required: false,
            channelTypes: [ChannelType.GuildVoice],
          },
        ],
      },
      {
        name: "reset",
        description: "remove every temporary voice hub",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "").toLowerCase();
    const rest = args.slice(1);
    const settings = data.settings;
    let response;

    if (sub === "setup") {
      const hubChannel = resolveHub(message.guild, rest[0]);
      if (!hubChannel) return message.safeReply("Provide a valid voice channel for the join-to-create hub.");

      let category;
      if (rest[1]) {
        category = ["same", "none", "hub"].includes(rest[1].toLowerCase())
          ? null
          : resolveCategory(message.guild, rest[1]);
        if (!category && !["same", "none", "hub"].includes(rest[1].toLowerCase())) {
          return message.safeReply("Could not find that category.");
        }
      }
      const creatorRole = rest[2] ? resolveRole(message.guild, rest[2]) : undefined;
      if (rest[2] && !creatorRole) return message.safeReply("Could not find that creator role.");
      const managerRole = rest[3] ? resolveRole(message.guild, rest[3]) : undefined;
      if (rest[3] && !managerRole) return message.safeReply("Could not find that manager role.");

      const hub = applySetup(settings, hubChannel, {
        category,
        creatorRole,
        managerRole,
      });
      await saveSettings(settings);
      response = hubSummary(hub, message.guild);
    } else if (sub === "access") {
      response = await modifyAccess(settings, message.guild, rest);
    } else if (sub === "defaults") {
      response = await setDefault(settings, message.guild, rest);
    } else if (sub === "remove") {
      response = await removeHub(settings, message.guild, rest[0]);
    } else if (sub === "list") {
      response = { embeds: [buildStatusEmbed(message.guild, getHubs(settings))] };
    } else if (sub === "status") {
      response = await statusResponse(settings, message.guild, rest[0]);
    } else if (sub === "reset") {
      settings.tempvoice = { hubs: [] };
      await saveSettings(settings);
      response = "Temporary voice configuration cleared.";
    } else {
      response = "Use `setup`, `access`, `defaults`, `remove`, `list`, `status` or `reset`.";
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;
    const guild = interaction.guild;
    let response;

    if (sub === "setup") {
      const hubChannel = interaction.options.getChannel("hub");
      if (!hubChannel || hubChannel.type !== ChannelType.GuildVoice) {
        return interaction.followUp("Choose a voice channel for the hub.");
      }
      const category = interaction.options.getChannel("category") || undefined;
      const creatorRole = interaction.options.getRole("creator_role") || undefined;
      const managerRole = interaction.options.getRole("manager_role") || undefined;
      const nameTemplate = interaction.options.getString("name_template") || undefined;
      const limit = interaction.options.getInteger("limit");
      const bitrate = interaction.options.getInteger("bitrate");

      const hub = applySetup(settings, hubChannel, {
        category,
        creatorRole,
        managerRole,
        nameTemplate,
        limit: limit ?? undefined,
        bitrate: bitrate ?? undefined,
      });
      await saveSettings(settings);
      response = hubSummary(hub, guild);
    } else if (sub.startsWith("access-")) {
      const [, type, action] = sub.split("-");
      const hubChannel = interaction.options.getChannel("hub");
      const role =
        action === "add" || action === "remove" ? interaction.options.getRole("role") || null : null;
      response = await modifyAccess(settings, guild, [hubChannel?.id, type, action, role?.id]);
    } else if (sub.startsWith("defaults-")) {
      const key = sub.slice("defaults-".length);
      const hubChannel = interaction.options.getChannel("hub");
      const value = interaction.options.get("value")?.value;
      response = await setDefault(settings, guild, [hubChannel?.id, key, String(value ?? "")]);
    } else if (sub === "remove") {
      const hubChannel = interaction.options.getChannel("hub");
      response = await removeHub(settings, guild, hubChannel?.id);
    } else if (sub === "list") {
      response = { embeds: [buildStatusEmbed(guild, getHubs(settings))] };
    } else if (sub === "status") {
      const hubChannel = interaction.options.getChannel("hub");
      response = await statusResponse(settings, guild, hubChannel?.id);
    } else if (sub === "reset") {
      settings.tempvoice = { hubs: [] };
      await saveSettings(settings);
      response = "Temporary voice configuration cleared.";
    } else {
      response = "Unknown temp voice subcommand.";
    }

    await interaction.followUp(response);
  },
};

/**
 * @param {import("discord.js").Guild} guild
 * @param {string} query
 */
function resolveHub(guild, query) {
  if (!query) return null;
  if (typeof query === "object" && query.id) query = query.id;
  const value = String(query);
  const byId = guild.channels.cache.get(value);
  if (byId && byId.type === ChannelType.GuildVoice) return byId;
  return guild.findMatchingVoiceChannels(value)[0] || null;
}

/**
 * @param {import("discord.js").Guild} guild
 * @param {string} query
 */
function resolveCategory(guild, query) {
  if (!query) return null;
  if (typeof query === "object" && query.id) query = query.id;
  const value = String(query);
  const byId = guild.channels.cache.get(value);
  if (byId && byId.type === ChannelType.GuildCategory) return byId;
  return guild.findMatchingChannels(value, [ChannelType.GuildCategory])[0] || null;
}

/**
 * @param {import("discord.js").Guild} guild
 * @param {string} query
 */
function resolveRole(guild, query) {
  if (!query) return null;
  if (typeof query === "object" && query.id) query = query.id;
  const value = String(query);
  const byId = guild.roles.cache.get(value);
  if (byId) return byId;
  return guild.findMatchingRoles(value)[0] || null;
}

/**
 * @param {object} settings
 * @param {import("discord.js").VoiceChannel} hubChannel
 */
function ensureHub(settings, hubChannel) {
  const hubs = ensureHubs(settings);
  let hub = hubs.find((item) => item.channel_id === hubChannel.id);
  if (!hub) {
    hub = {
      channel_id: hubChannel.id,
      category_id: null,
      creator_roles: [],
      manager_roles: [],
      blocked_roles: [],
      deny_timeout: true,
      deny_muted: true,
      name_template: TEMP_VOICE.DEFAULT_NAME,
      default_limit: TEMP_VOICE.DEFAULT_LIMIT,
      default_bitrate: TEMP_VOICE.DEFAULT_BITRATE,
      default_region: TEMP_VOICE.DEFAULT_REGION,
      empty_delay: TEMP_VOICE.EMPTY_DELAY,
      max_rooms: TEMP_VOICE.MAX_ROOMS,
      owner_leave: "TRANSFER",
    };
    hubs.push(hub);
    return hubs[hubs.length - 1];
  }
  return hub;
}

/**
 * @param {object} settings
 * @param {import("discord.js").VoiceChannel} hubChannel
 * @param {object} options
 */
function applySetup(settings, hubChannel, options) {
  const hub = ensureHub(settings, hubChannel);
  hub.empty_delay = getEmptyDelay(hub.empty_delay);
  if (options.category !== undefined) hub.category_id = options.category?.id || null;
  if (options.creatorRole !== undefined) hub.creator_roles = options.creatorRole ? [options.creatorRole.id] : [];
  if (options.managerRole !== undefined) hub.manager_roles = options.managerRole ? [options.managerRole.id] : [];
  if (options.nameTemplate !== undefined) hub.name_template = options.nameTemplate.slice(0, 100);
  if (options.limit !== undefined) hub.default_limit = Math.min(Math.max(Number(options.limit) || 0, 0), 99);
  if (options.bitrate !== undefined) {
    const maxKbps = Math.round(getMaxBitrate(hubChannel.guild) / 1000);
    hub.default_bitrate = Math.min(Math.max(Number(options.bitrate) || 64, 8), maxKbps) * 1000;
  }
  settings.markModified("tempvoice.hubs");
  return hub;
}

/**
 * @param {object} settings
 */
async function saveSettings(settings) {
  settings.markModified("tempvoice");
  await settings.save();
}

/**
 * @param {object} hub
 * @param {import("discord.js").Guild} guild
 */
function hubSummary(hub, guild) {
  const category = hub.category_id
    ? formatChannel(hub.category_id, guild)
    : `${formatChannel(hub.channel_id, guild)} category`;
  return [
    "`SYSTEM 128 // TEMP VOICE HUB`",
    `> HUB: ${formatChannel(hub.channel_id, guild)}`,
    `> CATEGORY: ${category}`,
    `> CREATORS: ${formatRoles(hub.creator_roles, guild)}`,
    `> MANAGERS: ${formatRoles(hub.manager_roles, guild)}`,
    `> BLOCKED: ${formatRoles(hub.blocked_roles, guild, "None")}`,
    `> DENY: timeout ${hub.deny_timeout === false ? "off" : "on"} • server mute ${hub.deny_muted === false ? "off" : "on"}`,
    `> NAME: \`${hub.name_template}\``,
    `> DEFAULTS: limit ${hub.default_limit} • ${Math.round((hub.default_bitrate || 64000) / 1000)} kbps • ${hub.default_region}`,
    `> CLEANUP: ${getEmptyDelay(hub.empty_delay)}s after empty • max ${hub.max_rooms} room(s)`,
    `> OWNER LEAVES: ${hub.owner_leave}`,
  ].join("\n");
}

/**
 * @param {object} settings
 * @param {import("discord.js").Guild} guild
 * @param {string[]} args
 */
async function modifyAccess(settings, guild, args) {
  const hubChannel = resolveHub(guild, args[0]);
  if (!hubChannel) return "Provide a valid voice channel for the hub.";
  const type = (args[1] || "").toLowerCase();
  const action = (args[2] || "").toLowerCase();
  if (!ACCESS_TYPES.includes(type) || !["add", "remove", "clear"].includes(action)) {
    return "Use `access <#hub> <creator|manager|blocked> <add|remove|clear> [role]`.";
  }

  const hub = findHub(settings, hubChannel.id);
  if (!hub) return "That channel is not configured as a temporary voice hub.";

  const field = type === "creator" ? "creator_roles" : type === "manager" ? "manager_roles" : "blocked_roles";
  if (!Array.isArray(hub[field])) hub[field] = [];

  if (action === "clear") {
    hub[field] = [];
    await saveSettings(settings);
    if (type === "creator") return "Creator role restriction cleared. Everyone can create rooms.";
    return type === "manager" ? "Manager role list cleared." : "Blocked role list cleared.";
  }

  const role = resolveRole(guild, args[3]);
  if (!role) return "Provide a valid role.";

  if (action === "add") {
    if (!hub[field].includes(role.id)) hub[field].push(role.id);
    await saveSettings(settings);
    return `${role} added to the ${type} list.`;
  }

  hub[field] = hub[field].filter((id) => id !== role.id);
  await saveSettings(settings);
  return `${role} removed from the ${type} list.`;
}

/**
 * @param {object} settings
 * @param {import("discord.js").Guild} guild
 * @param {string[]} args
 */
async function setDefault(settings, guild, args) {
  const hubChannel = resolveHub(guild, args[0]);
  if (!hubChannel) return "Provide a valid voice channel for the hub.";
  const key = (args[1] || "").toLowerCase();
  const value = args.slice(2).join(" ").trim();
  if (!DEFAULT_KEYS.includes(key)) {
    return `Use one of: ${DEFAULT_KEYS.map((item) => `\`${item}\``).join(", ")}.`;
  }

  const hub = findHub(settings, hubChannel.id);
  if (!hub) return "That channel is not configured as a temporary voice hub.";

  if (key === "name") {
    if (!value) return "Provide a name template.";
    hub.name_template = value.slice(0, 100);
  } else if (key === "limit") {
    const limit = Number(value);
    if (!Number.isInteger(limit) || limit < 0 || limit > 99) return "Limit must be a whole number between 0 and 99.";
    hub.default_limit = limit;
  } else if (key === "bitrate") {
    const kbps = Number(value);
    const maxKbps = Math.round(getMaxBitrate(guild) / 1000);
    if (!Number.isFinite(kbps) || kbps < 8 || kbps > maxKbps) {
      return `Bitrate must be between 8 and ${maxKbps} kbps.`;
    }
    hub.default_bitrate = Math.round(kbps) * 1000;
  } else if (key === "region") {
    hub.default_region = value.toLowerCase() || "auto";
  } else if (key === "empty-delay") {
    const seconds = Number(value);
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 2) return "Delay must be between 0 and 2 seconds.";
    hub.empty_delay = seconds;
  } else if (key === "max-rooms") {
    const maxRooms = Number(value);
    if (!Number.isInteger(maxRooms) || maxRooms < 1 || maxRooms > 5) return "Max rooms must be between 1 and 5.";
    hub.max_rooms = maxRooms;
  } else if (key === "owner-leave") {
    const mode = value.toUpperCase();
    if (!OWNER_LEAVE_MODES.includes(mode)) return "Owner leave must be `transfer`, `claim` or `delete`.";
    hub.owner_leave = mode;
  } else if (key === "deny-timeout" || key === "deny-muted") {
    const toggle = parseToggle(value);
    if (toggle === null) return `Use \`${key} on\` or \`${key} off\`.`;
    hub[key === "deny-timeout" ? "deny_timeout" : "deny_muted"] = toggle;
  }

  await saveSettings(settings);
  return `Default **${key}** updated for ${formatChannel(hubChannel.id, guild)}.`;
}

/**
 * @param {string} value
 * @returns {boolean|null}
 */
function parseToggle(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (TOGGLE_ON.includes(normalized)) return true;
  if (TOGGLE_OFF.includes(normalized)) return false;
  return null;
}

/**
 * @param {object} settings
 * @param {import("discord.js").Guild} guild
 * @param {string} query
 */
async function removeHub(settings, guild, query) {
  const hubChannel = resolveHub(guild, query);
  if (!hubChannel) return "Provide a valid voice channel for the hub.";
  const hubs = getHubs(settings);
  if (!hubs.some((hub) => hub.channel_id === hubChannel.id)) {
    return "That channel is not configured as a temporary voice hub.";
  }
  settings.tempvoice.hubs = hubs.filter((hub) => hub.channel_id !== hubChannel.id);
  await saveSettings(settings);
  return `Removed ${formatChannel(hubChannel.id, guild)} from the temporary voice configuration.`;
}

/**
 * @param {object} settings
 * @param {import("discord.js").Guild} guild
 * @param {string} [query]
 */
async function statusResponse(settings, guild, query) {
  const hubs = getHubs(settings);
  if (!query) return { embeds: [buildStatusEmbed(guild, hubs)] };

  const hubChannel = resolveHub(guild, query);
  if (!hubChannel) return "Could not find that voice channel.";
  const hub = hubs.find((item) => item.channel_id === hubChannel.id);
  if (!hub) return "That channel is not configured as a temporary voice hub.";
  return { embeds: [buildStatusEmbed(guild, [hub])] };
}
