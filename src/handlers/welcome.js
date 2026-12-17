const { EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { resolveTemplate, buildMemberContext } = require("@helpers/Placeholders");
const { error } = require("@helpers/Logger");

/**
 * Build the welcome payload for a member + resolved text
 * @param {import("discord.js").GuildMember} member
 * @param {string} text
 * @param {boolean} useEmbed
 */
function buildWelcomePayload(member, text, useEmbed = true) {
  const guild = member.guild;
  const avatar = member.user.displayAvatarURL({ size: 256 });
  const allowedMentions = { users: [member.id], roles: [], everyone: false };

  if (!useEmbed) {
    return { content: text.slice(0, 2000), allowedMentions };
  }

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: "SYSTEM 128 // WELCOME", iconURL: avatar })
    .setTitle(`Welcome to ${guild.name}`)
    .setDescription(text.slice(0, 4096) || `Welcome, ${member.displayName}!`)
    .setThumbnail(avatar)
    .setFooter({ text: guild.name, iconURL: guild.iconURL() ?? undefined })
    .setTimestamp();

  return { embeds: [embed], allowedMentions };
}

/**
 * Send the configured welcome message when a member joins
 * @param {import("discord.js").GuildMember} member
 * @param {object} settings
 */
async function handleMemberJoin(member, settings) {
  if (!member || !member.guild || !settings) return false;
  const cfg = settings.welcome;
  if (!cfg?.enabled) return false;
  if (cfg.ignore_bots !== false && member.user.bot) return false;
  if (!cfg.channel_id || !Array.isArray(cfg.messages) || cfg.messages.length === 0) return false;

  const guild = member.guild;
  const channel =
    guild.channels.cache.get(cfg.channel_id) ||
    (await guild.channels.fetch(cfg.channel_id).catch(() => null));
  if (!channel || !channel.isTextBased()) return false;

  const template = cfg.messages[Math.floor(Math.random() * cfg.messages.length)];
  const text = resolveTemplate(template, buildMemberContext(member));
  const payload = buildWelcomePayload(member, text, cfg.embed !== false);

  try {
    await channel.send(payload);
    return true;
  } catch (ex) {
    error("welcomeHandler", ex);
    return false;
  }
}

/**
 * Send a preview of a welcome message to a channel
 * @param {import("discord.js").GuildMember} member
 * @param {string} template
 * @param {import("discord.js").BaseGuildTextChannel} channel
 * @param {boolean} useEmbed
 */
async function sendWelcomePreview(member, template, channel, useEmbed = true) {
  const text = resolveTemplate(template, buildMemberContext(member));
  const payload = buildWelcomePayload(member, text, useEmbed);
  await channel.send(payload);
}

module.exports = {
  handleMemberJoin,
  sendWelcomePreview,
  buildWelcomePayload,
};
