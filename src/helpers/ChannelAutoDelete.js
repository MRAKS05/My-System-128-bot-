const { markBotDeleted } = require("@helpers/BotDeleted");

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
 * Normalize a stored or user-provided rule target
 * @param {string} target
 * @returns {"HUMANS"|"BOTS"|"BOTH"}
 */
function normalizeTarget(target) {
  const value = String(target || "BOTH").trim().toUpperCase();
  if (value === "HUMAN" || value === "USER" || value === "USERS") return "HUMANS";
  if (value === "BOT") return "BOTS";
  if (value === "HUMANS" || value === "BOTS" || value === "BOTH") return value;
  return "BOTH";
}

/**
 * Check whether a message author matches the rule target
 * @param {import("discord.js").Message} message
 * @param {"HUMANS"|"BOTS"|"BOTH"} target
 */
function matchesTarget(message, target) {
  const isBot = Boolean(message.author?.bot);
  const normalized = normalizeTarget(target);
  if (normalized === "HUMANS") return !isBot;
  if (normalized === "BOTS") return isBot;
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
    markBotDeleted(message.id);
    message.delete().catch(() => {});
  }, seconds * 1000);
  if (typeof timer.unref === "function") timer.unref();
  return true;
}

module.exports = {
  MIN_INTERVAL_SECONDS,
  MAX_INTERVAL_SECONDS,
  getAutoDeleteRule,
  normalizeTarget,
  matchesTarget,
  scheduleChannelAutoDelete,
};
