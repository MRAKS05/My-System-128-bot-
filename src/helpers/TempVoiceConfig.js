const { EmbedBuilder } = require("discord.js");
const { EMBED_COLORS, TEMP_VOICE } = require("@root/config");

const DEFAULT_HUB = {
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

/**
 * @param {object} settings
 * @returns {Array<object>}
 */
function getHubs(settings) {
  return Array.isArray(settings?.tempvoice?.hubs) ? settings.tempvoice.hubs : [];
}

/**
 * @param {object} settings
 * @returns {Array<object>}
 */
function ensureHubs(settings) {
  if (!settings.tempvoice) settings.tempvoice = {};
  if (!Array.isArray(settings.tempvoice.hubs)) settings.tempvoice.hubs = [];
  return settings.tempvoice.hubs;
}

/**
 * @param {object} settings
 * @param {string} channelId
 * @returns {object|null}
 */
function findHub(settings, channelId) {
  return getHubs(settings).find((hub) => hub.channel_id === channelId) || null;
}

/**
 * @param {import("discord.js").Guild} guild
 * @returns {number}
 */
function getMaxBitrate(guild) {
  const tier = Number(guild?.premiumTier) || 0;
  return [96000, 128000, 256000, 384000][Math.min(tier, 3)];
}

/**
 * @param {number|string} value
 * @param {import("discord.js").Guild} guild
 * @returns {number}
 */
function clampBitrate(value, guild) {
  const parsed = Number(value);
  const bitrate = Number.isFinite(parsed) && parsed > 0 ? parsed : TEMP_VOICE.DEFAULT_BITRATE;
  return Math.max(8000, Math.min(bitrate, getMaxBitrate(guild)));
}

/**
 * Empty rooms are removed almost immediately so nobody can slip into an abandoned room.
 * @param {number|string} value
 * @returns {number}
 */
function getEmptyDelay(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return TEMP_VOICE.EMPTY_DELAY;
  return Math.min(Math.max(parsed, 0), TEMP_VOICE.EMPTY_DELAY);
}

/**
 * @param {string} template
 * @param {import("discord.js").GuildMember} member
 * @param {number} [number]
 * @returns {string}
 */
function formatRoomName(template, member, number = 0) {
  const source = String(template || TEMP_VOICE.DEFAULT_NAME);
  const name = source
    .replace(/{user}/gi, member.user.username)
    .replace(/{nickname}/gi, member.displayName)
    .replace(/{number}/gi, String(number || ""))
    .trim();

  return (name || `${member.displayName}'s room`).slice(0, 100);
}

/**
 * @param {string[]} ids
 * @param {import("discord.js").Guild} guild
 * @param {string} [fallback]
 * @returns {string}
 */
function formatRoles(ids, guild, fallback = "Everyone") {
  if (!Array.isArray(ids) || ids.length === 0) return fallback;
  return ids.map((id) => (guild.roles.cache.has(id) ? `<@&${id}>` : `\`${id}\``)).join(", ");
}

/**
 * @param {string} channelId
 * @param {import("discord.js").Guild} guild
 * @param {string} fallback
 * @returns {string}
 */
function formatChannel(channelId, guild, fallback = "Not set") {
  if (!channelId) return fallback;
  const channel = guild.channels.cache.get(channelId);
  return channel ? `<#${channelId}>` : `\`${channelId}\``;
}

/**
 * @param {import("discord.js").Guild} guild
 * @param {Array<object>} hubs
 * @returns {EmbedBuilder}
 */
function buildStatusEmbed(guild, hubs) {
  const embed = new EmbedBuilder()
    .setColor(TEMP_VOICE.PANEL_COLOR || EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: "SYSTEM 128 // TEMP VOICE CONFIG" })
    .setFooter({ text: `Server max bitrate: ${Math.round(getMaxBitrate(guild) / 1000)} kbps` });

  if (!hubs.length) {
    return embed.setDescription(
      "No join-to-create hubs configured yet.\n\nUse `/tempvoice setup` with a voice channel to create one."
    );
  }

  embed.setDescription(
    `Configured hubs: **${hubs.length}**\n` +
      "Each hub can have its own category, creator roles, manager roles, defaults and cleanup rules."
  );

  hubs.slice(0, 10).forEach((hub, index) => {
    const category = hub.category_id
      ? formatChannel(hub.category_id, guild, "Hub category")
      : `${formatChannel(hub.channel_id, guild)} category`;
    const ownerLeave = String(hub.owner_leave || "TRANSFER").toUpperCase();

    embed.addFields({
      name: `${index + 1}. ${formatChannel(hub.channel_id, guild, "Deleted channel")}`,
      value: [
        `**Category:** ${category}`,
        `**Creators:** ${formatRoles(hub.creator_roles, guild)}`,
        `**Managers:** ${formatRoles(hub.manager_roles, guild)}`,
        `**Blocked:** ${formatRoles(hub.blocked_roles, guild, "None")}`,
        `**Deny timeout:** ${hub.deny_timeout === false ? "off" : "on"} • **Deny server mute:** ${hub.deny_muted === false ? "off" : "on"}`,
        `**Name:** \`${hub.name_template || TEMP_VOICE.DEFAULT_NAME}\``,
        `**Defaults:** limit ${hub.default_limit ?? 0} • ${Math.round((hub.default_bitrate || 64000) / 1000)} kbps • ${hub.default_region || "auto"}`,
        `**Cleanup:** ${getEmptyDelay(hub.empty_delay)}s after empty • max ${hub.max_rooms ?? 1} room(s) per user`,
        `**Owner leaves:** ${ownerLeave}`,
      ].join("\n"),
    });
  });

  if (hubs.length > 10) {
    embed.addFields({ name: "Note", value: "Only the first 10 hubs are shown." });
  }

  return embed;
}

module.exports = {
  DEFAULT_HUB,
  getHubs,
  ensureHubs,
  findHub,
  getMaxBitrate,
  clampBitrate,
  getEmptyDelay,
  formatRoomName,
  formatRoles,
  formatChannel,
  buildStatusEmbed,
};
