const { MessageFlags } = require("discord.js");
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
  const isV2 = Boolean(payload.flags && (payload.flags & MessageFlags.IsComponentsV2) === MessageFlags.IsComponentsV2);

  const next = previous
    .then(async () => {
      const me = channel.guild?.members?.me;
      const perms = me ? channel.permissionsFor(me) : null;
      const needed = isV2
        ? ["ViewChannel", "SendMessages"]
        : ["ViewChannel", "SendMessages", "EmbedLinks"];
      if (perms && !perms.has(needed)) return;
      await channel.send({ allowedMentions: { parse: [] }, ...payload });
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
 * Send a log payload to a configured log channel
 * @param {import('discord.js').Guild} guild
 * @param {string} channelId
 * @param {object} payload
 */
async function sendLog(guild, channelId, payload) {
  const channel = await resolveLogChannel(guild, channelId);
  if (!channel || !channel.isTextBased()) return;
  return enqueueLog(channel, payload);
}

module.exports = {
  sendLog,
  resolveLogChannel,
};
