const MIN_INTERVAL_SECONDS = 1;
const MAX_INTERVAL_SECONDS = 86400;

/**
 * Find the auto-delete rule for a channel
 * @param {object} settings
 * @param {string} channelId
 */
function getAutoDeleteRule(settings, channelId) {
  const rules = Array.isArray(settings?.channel_autodelete) ? settings.channel_autodelete : [];
  return rules.find((rule) => rule.channel_id === channelId) || null;
}

/**
 * Check whether a message author matches the rule target
 * @param {import("discord.js").Message} message
 * @param {"HUMANS"|"BOTS"|"BOTH"} target
 */
function matchesTarget(message, target) {
  const isBot = Boolean(message.author?.bot);
  if (target === "HUMANS") return !isBot;
  if (target === "BOTS") return isBot;
  return true;
}

/**
 * Schedule deletion of a message if the channel has auto-delete configured
 * @param {import("discord.js").Message} message
 * @param {object} settings
 */
function scheduleChannelAutoDelete(message, settings) {
  if (!message?.channelId) return false;
  const rule = getAutoDeleteRule(settings, message.channelId);
  if (!rule) return false;
  if (!matchesTarget(message, rule.target || "BOTH")) return false;

  const interval = Number(rule.interval);
  const seconds = Math.min(
    Math.max(Number.isFinite(interval) ? interval : 60, MIN_INTERVAL_SECONDS),
    MAX_INTERVAL_SECONDS
  );

  const timer = setTimeout(() => {
    message.delete().catch(() => {});
  }, seconds * 1000);
  if (typeof timer.unref === "function") timer.unref();
  return true;
}

module.exports = {
  MIN_INTERVAL_SECONDS,
  MAX_INTERVAL_SECONDS,
  getAutoDeleteRule,
  matchesTarget,
  scheduleChannelAutoDelete,
};
