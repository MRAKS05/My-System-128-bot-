const { logMessageUpdate } = require("@helpers/MessageLog");
const { getSettings } = require("@schemas/Guild");
const { enforceChannelRules } = require("@helpers/ChannelRules");
const { automodHandler } = require("@src/handlers");

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').Message|import('discord.js').PartialMessage} oldMessage
 * @param {import('discord.js').Message|import('discord.js').PartialMessage} newMessage
 */
module.exports = async (client, oldMessage, newMessage) => {
  if (!newMessage.guild) return;
  logMessageUpdate(oldMessage, newMessage).catch(() => {});

  if (newMessage.partial || !newMessage.author || newMessage.author.bot) return;
  if (oldMessage.content != null && oldMessage.content === newMessage.content) return;

  const settings = await getSettings(newMessage.guild);
  const ruleResult = await enforceChannelRules(newMessage, settings, { isEdit: true }).catch(() => ({
    deleted: false,
  }));
  if (ruleResult.deleted) return;
  await automodHandler.performAutomod(newMessage, settings, { isEdit: true }).catch(() => {});
};
