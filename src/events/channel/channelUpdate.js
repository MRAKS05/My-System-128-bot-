const { ChannelType } = require("discord.js");
const { handleChannelUpdate } = require("@handlers/tempVoice");

/**
 * @param {import("@src/structures").BotClient} client
 * @param {import("discord.js").GuildChannel} oldChannel
 * @param {import("discord.js").GuildChannel} newChannel
 */
module.exports = async (client, oldChannel, newChannel) => {
  if (oldChannel.type !== ChannelType.GuildVoice || newChannel.type !== ChannelType.GuildVoice) return;
  await handleChannelUpdate(oldChannel, newChannel).catch(() => {});
};
