const { ChannelType } = require("discord.js");
const { handleChannelDelete } = require("@handlers/tempVoice");

/**
 * @param {import("@src/structures").BotClient} client
 * @param {import("discord.js").GuildChannel} channel
 */
module.exports = async (client, channel) => {
  if (channel.type !== ChannelType.GuildVoice) return;
  await handleChannelDelete(channel).catch(() => {});
};
