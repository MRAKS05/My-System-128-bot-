const { GuildChannel, ChannelType } = require("discord.js");

/**
 * Check if bot has permission to send embeds
 */
GuildChannel.prototype.canSendEmbeds = function () {
  const sendPerm = this.isThread?.() ? "SendMessagesInThreads" : "SendMessages";
  return this.permissionsFor(this.guild.members.me).has(["ViewChannel", sendPerm, "EmbedLinks"]);
};

/**
 * Safely send a message to the channel
 * @param {string|import('discord.js').MessagePayload|import('discord.js').MessageOptions} content
 * @param {number} [seconds]
 */
GuildChannel.prototype.safeSend = async function (content, seconds) {
  if (!content) return;
  const isThread = Boolean(this.isThread?.());
  if (
    !isThread &&
    this.type !== ChannelType.GuildText &&
    this.type !== ChannelType.DM &&
    this.type !== ChannelType.GuildVoice
  )
    return;

  const perms = ["ViewChannel", isThread ? "SendMessagesInThreads" : "SendMessages"];
  if (this.type === ChannelType.GuildVoice) perms.push("Connect");

  if (content.embeds && content.embeds.length > 0) perms.push("EmbedLinks");
  if (!this.permissionsFor(this.guild.members.me).has(perms)) return;

  try {
    if (!seconds) return await this.send(content);
    const reply = await this.send(content);
    setTimeout(() => reply.deletable && reply.delete().catch((ex) => {}), seconds * 1000);
  } catch (ex) {
    this.client.logger.error(`safeSend`, ex);
  }
};
