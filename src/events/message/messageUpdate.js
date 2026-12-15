const { logMessageUpdate } = require("@helpers/LogUtils");

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').Message|import('discord.js').PartialMessage} oldMessage
 * @param {import('discord.js').Message|import('discord.js').PartialMessage} newMessage
 */
module.exports = async (client, oldMessage, newMessage) => {
  if (!newMessage.guild) return;
  logMessageUpdate(oldMessage, newMessage).catch(() => {});
};
