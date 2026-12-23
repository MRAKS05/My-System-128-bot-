const { ChannelType } = require("discord.js");
const { handleChannelDelete } = require("@handlers/tempVoice");
const { getSettings } = require("@schemas/Guild");
const { cleanupChannelRule } = require("@helpers/ChannelRules");
const { cleanupStickyState } = require("@helpers/ChannelSticky");

/**
 * @param {import("@src/structures").BotClient} client
 * @param {import("discord.js").GuildChannel} channel
 */
module.exports = async (client, channel) => {
  cleanupStickyState(channel.id);
  if (channel.guild) {
    const settings = await getSettings(channel.guild).catch(() => null);
    if (settings && cleanupChannelRule(settings, channel.id)) {
      await settings.save().catch(() => {});
    }
  }

  if (channel.type !== ChannelType.GuildVoice) return;
  await handleChannelDelete(channel).catch(() => {});
};
