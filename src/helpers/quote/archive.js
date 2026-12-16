const { AttachmentBuilder, ChannelType } = require("discord.js");
const { getSettings } = require("@schemas/Guild");
const { error } = require("@helpers/Logger");

const ARCHIVE_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

/**
 * Resolve the configured quotes archive channel for a guild
 * @param {import("discord.js").Guild} guild
 */
async function getQuotesChannel(guild) {
  if (!guild) return null;
  const settings = await getSettings(guild).catch(() => null);
  const channelId = settings?.quotes_channel_id;
  if (!channelId) return null;

  const channel =
    guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !ARCHIVE_CHANNEL_TYPES.includes(channel.type)) return null;
  return channel;
}

/**
 * @param {import("discord.js").Message} target
 * @param {import("discord.js").User} author
 */
function buildArchiveContent(target, author) {
  return `Quoted by <@${author.id}> • [Jump to original](${target.url})`;
}

/**
 * Save a copy of a quote in the configured quotes channel
 * @param {import("discord.js").Message} target
 * @param {import("discord.js").User} author
 * @param {{ buffer?: Buffer, embed?: import("discord.js").EmbedBuilder, skipChannelId?: string }} options
 */
async function archiveQuote(target, author, options = {}) {
  const channel = await getQuotesChannel(target?.guild);
  if (!channel) return null;
  if (options.skipChannelId && channel.id === options.skipChannelId) return null;

  const payload = {
    content: buildArchiveContent(target, author),
    allowedMentions: { parse: [] },
  };

  if (options.buffer) {
    payload.files = [new AttachmentBuilder(options.buffer, { name: "quote.png" })];
  } else if (options.embed) {
    payload.embeds = [options.embed];
  } else {
    return null;
  }

  const sent = await channel.send(payload).catch((ex) => {
    error("quoteArchive", ex);
    return null;
  });
  return sent || null;
}

/**
 * Keep the archived quote image in sync when its style is changed
 * @param {import("@src/structures").BotClient} client
 * @param {{ channelId: string, messageId: string } | null} archive
 * @param {{ buffer?: Buffer }} options
 */
async function updateArchivedQuote(client, archive, options = {}) {
  if (!archive?.channelId || !archive?.messageId || !options.buffer) return;

  const channel =
    client.channels.cache.get(archive.channelId) ||
    (await client.channels.fetch(archive.channelId).catch(() => null));
  if (!channel || !ARCHIVE_CHANNEL_TYPES.includes(channel.type)) return;

  const message = await channel.messages.fetch(archive.messageId).catch(() => null);
  if (!message) return;

  await message
    .edit({
      files: [new AttachmentBuilder(options.buffer, { name: "quote.png" })],
      attachments: [],
    })
    .catch((ex) => error("quoteArchiveUpdate", ex));
}

module.exports = {
  ARCHIVE_CHANNEL_TYPES,
  getQuotesChannel,
  archiveQuote,
  updateArchivedQuote,
};
