const { EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { getSettings } = require("@schemas/Guild");
const { error } = require("@helpers/Logger");

const sendQueues = new Map();

/**
 * Resolve a log channel from cache or the API
 * @param {import('discord.js').Guild} guild
 * @param {string} channelId
 */
async function resolveLogChannel(guild, channelId) {
  if (!guild || !channelId) return null;
  const cached = guild.channels.cache.get(channelId);
  if (cached) return cached;
  return guild.channels.fetch(channelId).catch(() => null);
}

/**
 * Send a log payload through a per-channel queue so bursts never overlap
 * @param {import('discord.js').GuildChannel} channel
 * @param {object} payload
 */
function enqueueLog(channel, payload) {
  const key = channel.id;
  const previous = sendQueues.get(key) || Promise.resolve();

  const next = previous
    .then(async () => {
      const me = channel.guild?.members?.me;
      const perms = me ? channel.permissionsFor(me) : null;
      if (perms && !perms.has(["ViewChannel", "SendMessages", "EmbedLinks"])) return;
      await channel.send({ ...payload, allowedMentions: { parse: [] } });
    })
    .catch((ex) => {
      error("sendLog", ex);
    })
    .finally(() => {
      if (sendQueues.get(key) === next) sendQueues.delete(key);
    });

  sendQueues.set(key, next);
  return next;
}

/**
 * Send an embed payload to a configured log channel
 * @param {import('discord.js').Guild} guild
 * @param {string} channelId
 * @param {object} payload
 */
async function sendLog(guild, channelId, payload) {
  const channel = await resolveLogChannel(guild, channelId);
  if (!channel || !channel.isTextBased()) return;
  return enqueueLog(channel, payload);
}

/**
 * Truncate text to a safe embed length
 * @param {string} text
 * @param {number} max
 */
function truncate(text, max = 1024) {
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

/**
 * Format attachment links for an embed field
 * @param {import('discord.js').Message} message
 */
function formatAttachments(message) {
  if (!message?.attachments?.size) return null;
  return truncate(
    message.attachments
      .map((attachment) => `[${attachment.name}](${attachment.url})`)
      .slice(0, 10)
      .join("\n")
  );
}

/**
 * Add common message information fields to an embed
 * @param {EmbedBuilder} embed
 * @param {import('discord.js').Message} message
 */
function addMessageFields(embed, message) {
  const channel = message.channel;
  const author = message.author;

  embed.addFields(
    {
      name: "Channel",
      value: channel ? `${channel.toString()} [${channel.id}]` : "Unknown",
      inline: true,
    },
    {
      name: "Author",
      value: author ? `${author.tag} [${author.id}]${author.bot ? " (BOT)" : ""}` : "Unknown",
      inline: true,
    },
    {
      name: "Message ID",
      value: `\`${message.id}\``,
      inline: true,
    }
  );

  if (message.url) {
    embed.addFields({ name: "Jump", value: `[Open message](${message.url})`, inline: false });
  }
}

/**
 * Check whether message logging is configured for a channel
 * @param {object} settings
 * @param {string} channelId
 */
function isMessageLogChannel(settings, channelId) {
  return Array.isArray(settings?.msglog_channels) && settings.msglog_channels.includes(channelId);
}

/**
 * Log a newly sent message
 * @param {import('discord.js').Message} message
 * @param {object} [settings]
 */
async function logMessageCreate(message, settings) {
  if (!message?.guild || !message.channel) return;
  settings = settings || (await getSettings(message.guild));
  const channels = settings.msglog_channels || [];
  if (channels.length === 0) return;

  // never log the log channels themselves (avoids feedback loops)
  if (isMessageLogChannel(settings, message.channelId)) return;

  const author = message.author;
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({
      name: `${author.tag}${author.bot ? " [BOT]" : ""}`,
      iconURL: author.displayAvatarURL(),
    })
    .setDescription(truncate(message.content || "*No text content*", 4096))
    .setFooter({ text: "SYSTEM 128 // MESSAGE LOG" })
    .setTimestamp();

  addMessageFields(embed, message);

  const attachments = formatAttachments(message);
  if (attachments) embed.addFields({ name: "Attachments", value: attachments });
  const image = message.attachments.find((attachment) => attachment.contentType?.startsWith("image/"));
  if (image) embed.setImage(image.url);

  await Promise.all(channels.map((channelId) => sendLog(message.guild, channelId, { embeds: [embed] })));
}

/**
 * Log an edited message
 * @param {import('discord.js').Message|import('discord.js').PartialMessage} oldMessage
 * @param {import('discord.js').Message|import('discord.js').PartialMessage} newMessage
 */
async function logMessageUpdate(oldMessage, newMessage) {
  const message = newMessage?.partial ? await newMessage.fetch().catch(() => newMessage) : newMessage;
  if (!message?.guild || !message.channel) return;

  const settings = await getSettings(message.guild);
  const channels = settings.msglog_channels || [];
  if (channels.length === 0 || isMessageLogChannel(settings, message.channelId)) return;

  const before = oldMessage?.partial ? null : oldMessage?.content;
  const after = message.content;
  if (before === after && oldMessage?.attachments?.size === message.attachments?.size) return;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.WARNING)
    .setAuthor({
      name: `Message Edited • ${message.author.tag}${message.author.bot ? " [BOT]" : ""}`,
      iconURL: message.author.displayAvatarURL(),
    })
    .setFooter({ text: "SYSTEM 128 // MESSAGE LOG" })
    .setTimestamp();

  if (before === null) {
    embed.setDescription(`**After:**\n${truncate(after || "*No text content*", 4000)}`);
  } else {
    embed.addFields(
      { name: "Before", value: truncate(before || "*No text content*", 1024) },
      { name: "After", value: truncate(after || "*No text content*", 1024) }
    );
  }

  addMessageFields(embed, message);

  await Promise.all(channels.map((channelId) => sendLog(message.guild, channelId, { embeds: [embed] })));
}

/**
 * Log a deleted message
 * @param {import('discord.js').Message|import('discord.js').PartialMessage} message
 */
async function logMessageDelete(message) {
  if (message.partial) return;
  if (!message.guild || !message.channel) return;

  const settings = await getSettings(message.guild);
  const channels = settings.msglog_channels || [];
  if (channels.length === 0 || isMessageLogChannel(settings, message.channelId)) return;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.ERROR)
    .setAuthor({
      name: `Message Deleted • ${message.author.tag}${message.author.bot ? " [BOT]" : ""}`,
      iconURL: message.author.displayAvatarURL(),
    })
    .setDescription(truncate(message.content || "*No text content*", 4096))
    .setFooter({ text: "SYSTEM 128 // MESSAGE LOG" })
    .setTimestamp();

  addMessageFields(embed, message);

  const attachments = formatAttachments(message);
  if (attachments) embed.addFields({ name: "Attachments", value: attachments });

  await Promise.all(channels.map((channelId) => sendLog(message.guild, channelId, { embeds: [embed] })));
}

/**
 * Log a bulk message deletion
 * @param {import('discord.js').Collection<string, import('discord.js').Message|import('discord.js').PartialMessage>} messages
 * @param {import('discord.js').GuildBasedChannel} channel
 */
async function logMessageDeleteBulk(messages, channel) {
  if (!channel?.guild) return;

  const settings = await getSettings(channel.guild);
  const channels = settings.msglog_channels || [];
  if (channels.length === 0 || isMessageLogChannel(settings, channel.id)) return;

  const lines = messages
    .map((message) => {
      const author = message.author ? `${message.author.tag}` : "Unknown";
      return `**${author}:** ${truncate(message.content || "*No text content*", 160)}`;
    })
    .slice(0, 25)
    .join("\n");

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.ERROR)
    .setAuthor({ name: `Bulk Messages Deleted • ${messages.size}` })
    .setDescription(truncate(lines || "*No message content cached*", 4000))
    .addFields({ name: "Channel", value: `${channel.toString()} [${channel.id}]`, inline: true })
    .setFooter({ text: "SYSTEM 128 // MESSAGE LOG" })
    .setTimestamp();

  await Promise.all(channels.map((channelId) => sendLog(channel.guild, channelId, { embeds: [embed] })));
}

module.exports = {
  sendLog,
  logMessageCreate,
  logMessageUpdate,
  logMessageDelete,
  logMessageDeleteBulk,
  isMessageLogChannel,
};
