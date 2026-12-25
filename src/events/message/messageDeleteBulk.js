const { logMessageDeleteBulk } = require("@helpers/MessageLog");
const { handleStickyBulkDelete } = require("@helpers/ChannelSticky");
const { cleanupDeletedMessageRecords } = require("@helpers/EmbedCleanup");

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').Collection<string, import('discord.js').Message|import('discord.js').PartialMessage>} messages
 * @param {import('discord.js').GuildBasedChannel} channel
 */
module.exports = async (client, messages, channel) => {
  if (!channel.guild) return;
  logMessageDeleteBulk(messages, channel).catch(() => {});
  await handleStickyBulkDelete(client, messages, channel).catch(() => {});
  await cleanupDeletedMessageRecords([...messages.keys()]).catch(() => {});
};
