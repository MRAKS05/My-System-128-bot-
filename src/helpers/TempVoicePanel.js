const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require("discord.js");
const { EMBED_COLORS, TEMP_VOICE } = require("@root/config");

/**
 * @param {import("discord.js").VoiceChannel} channel
 */
function everyoneOverwrite(channel) {
  return channel.permissionOverwrites.cache.get(channel.guild.id);
}

/**
 * @param {import("discord.js").VoiceChannel} channel
 */
function isLocked(channel) {
  const overwrite = everyoneOverwrite(channel);
  return Boolean(overwrite?.deny.has("Connect"));
}

/**
 * @param {import("discord.js").VoiceChannel} channel
 */
function isHidden(channel) {
  const overwrite = everyoneOverwrite(channel);
  return Boolean(overwrite?.deny.has("ViewChannel"));
}

/**
 * @param {object} room
 * @param {import("discord.js").VoiceChannel} channel
 */
function buildPanel(room, channel) {
  const owner = room.owner_id ? channel.guild.members.cache.get(room.owner_id) : null;
  const hidden = isHidden(channel);
  const locked = hidden ? Boolean(room.locked) : isLocked(channel);
  const humans = channel.members.filter((member) => !member.user.bot).size;
  const limit = Number(room.limit) || 0;
  const bitrate = Math.round((Number(room.bitrate) || channel.bitrate || 64000) / 1000);
  const region = room.region && room.region !== "auto" ? room.region : "Auto";

  const embed = new EmbedBuilder()
    .setColor(TEMP_VOICE.PANEL_COLOR || EMBED_COLORS.BOT_EMBED)
    .setAuthor({
      name: "SYSTEM 128 // VOICE CONTROL",
      iconURL: channel.client.user.displayAvatarURL({ size: 128 }),
    })
    .setTitle(channel.name)
    .setDescription(
      [
        `> **Owner** ${room.owner_id ? `<@${room.owner_id}>` : "Unclaimed"}`,
        `> **Members** ${humans}${limit ? ` / ${limit}` : " / unlimited"}`,
        `> **Privacy** ${locked ? "🔒 Locked" : "🔓 Unlocked"} • ${hidden ? "🙈 Hidden" : "👁️ Visible"}`,
        `> **Quality** ${bitrate} kbps • ${region} region`,
      ].join("\n")
    )
    .setFooter({ text: `SYSTEM 128 // TEMP ROOM • ${channel.id}` });

  if (owner) embed.setThumbnail(owner.user.displayAvatarURL({ size: 128 }));

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`tv:rename:${channel.id}`).setLabel("Rename").setEmoji("✏️").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`tv:limit:${channel.id}`).setLabel("Limit").setEmoji("👥").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`tv:lock:${channel.id}`)
      .setLabel(locked ? "Unlock" : "Lock")
      .setEmoji(locked ? "🔓" : "🔒")
      .setStyle(locked ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`tv:hide:${channel.id}`)
      .setLabel(hidden ? "Show" : "Hide")
      .setEmoji(hidden ? "👁️" : "🙈")
      .setStyle(hidden ? ButtonStyle.Secondary : ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`tv:delete:${channel.id}`).setLabel("Delete").setEmoji("🗑️").setStyle(ButtonStyle.Danger)
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`tv:bitrate:${channel.id}`)
      .setLabel("Bitrate")
      .setEmoji("🎚️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`tv:kick:${channel.id}`).setLabel("Kick").setEmoji("👢").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`tv:permit:${channel.id}`).setLabel("Permit").setEmoji("✅").setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`tv:transfer:${channel.id}`)
      .setLabel("Transfer")
      .setEmoji("👑")
      .setStyle(ButtonStyle.Primary)
  );

  const row3 = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`tv:more:${channel.id}`)
      .setPlaceholder("More controls...")
      .addOptions(
        { label: "Block member", value: "block", emoji: "🚫" },
        { label: "Unblock member", value: "unblock", emoji: "♻️" },
        { label: "Claim room", value: "claim", emoji: "👑" },
        { label: "Region", value: "region", emoji: "🌐" },
        { label: "Room info", value: "info", emoji: "ℹ️" },
        { label: "Refresh panel", value: "refresh", emoji: "🔄" }
      )
  );

  const content = room.owner_id
    ? `<@${room.owner_id}> your temporary voice room is ready. Use the controls below.`
    : "Temporary voice room controls.";

  return {
    content,
    embeds: [embed],
    components: [row1, row2, row3],
  };
}

/**
 * @param {object} room
 * @param {import("discord.js").VoiceChannel} channel
 */
function buildInfoEmbed(room, channel) {
  return buildPanel(room, channel).embeds[0];
}

module.exports = {
  isLocked,
  isHidden,
  buildPanel,
  buildInfoEmbed,
};
