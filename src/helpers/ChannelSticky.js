const { MessageFlags } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { accentCard, buildV2Payload } = require("@helpers/Cards");
const { getSettings } = require("@schemas/Guild");
const {
  COPY,
  isRuleChannel,
  getRule,
  normalizeRule,
  getEffectiveStickyMode,
  getMissingBotPermissions,
  buildAutoStickyBody,
} = require("@helpers/ChannelRules");

const DEBOUNCE_MS = 5000;
const MIN_INTERVAL_MS = 10000;
const SELF_DELETE_TTL_MS = 60 * 1000;
const SUPPRESS_NOTIFICATIONS = MessageFlags.SuppressNotifications ?? 4096;

const schedulerState = new Map();
const selfDeletes = new Map();

function getState(channelId) {
  let state = schedulerState.get(channelId);
  if (!state) {
    state = { timer: null, chain: Promise.resolve(), pending: 0, lastPostedAt: 0 };
    schedulerState.set(channelId, state);
  }
  return state;
}

function runExclusive(channelId, task) {
  const state = getState(channelId);
  state.pending += 1;
  const run = state.chain.then(task, task);
  state.chain = run
    .catch(() => {})
    .finally(() => {
      state.pending -= 1;
    });
  return run;
}

function cancelTimer(channelId) {
  const state = schedulerState.get(channelId);
  if (!state?.timer) return;
  clearTimeout(state.timer);
  state.timer = null;
}

function markStickySelfDelete(messageId) {
  if (!messageId) return;
  selfDeletes.set(messageId, Date.now());
  const timer = setTimeout(() => selfDeletes.delete(messageId), SELF_DELETE_TTL_MS);
  timer.unref?.();
}

function consumeStickySelfDelete(messageId) {
  if (!messageId || !selfDeletes.has(messageId)) return false;
  selfDeletes.delete(messageId);
  return true;
}

function ensureStickyShape(rule) {
  if (!rule.sticky || typeof rule.sticky !== "object") {
    rule.sticky = { auto_enabled: true, content: "", message_id: null };
  }
  if (rule.sticky.auto_enabled === undefined) rule.sticky.auto_enabled = true;
  if (typeof rule.sticky.content !== "string") rule.sticky.content = "";
  if (!rule.sticky.message_id) rule.sticky.message_id = null;
  return rule;
}

/**
 * Build the outgoing sticky message payload for a channel rule
 * @param {object} rule
 * @param {import("discord.js").Guild} guild
 */
function buildStickyPayload(rule, guild) {
  const normalized = normalizeRule(rule);
  if (getEffectiveStickyMode(normalized) === "custom") {
    return {
      content: normalized.sticky.content.slice(0, 1900),
      allowedMentions: { parse: [] },
      flags: SUPPRESS_NOTIFICATIONS,
    };
  }

  const card = accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    eyebrow: COPY.eyebrow,
    heading: "Transmission gate",
    body: buildAutoStickyBody(normalized, guild),
    footer: COPY.stickyFooter,
  });
  const payload = buildV2Payload([card]);
  payload.flags = (payload.flags || 0) | SUPPRESS_NOTIFICATIONS;
  return payload;
}

async function deleteStickyMessage(channel, messageId) {
  if (!channel || !messageId) return;
  markStickySelfDelete(messageId);
  const cached = channel.messages?.cache?.get?.(messageId);
  if (cached?.deletable) {
    try {
      await cached.delete();
      return;
    } catch {
      // fall through to REST delete
    }
  }
  try {
    if (typeof channel.messages?.delete === "function") {
      await channel.messages.delete(messageId);
      return;
    }
  } catch {
    // fall through to fetched-message delete
  }
  try {
    const fetched = await channel.messages?.fetch?.(messageId).catch(() => null);
    if (fetched?.deletable) await fetched.delete();
  } catch {
    // ignore missing/deleted sticky copies
  }
}

async function replaceSticky(guild, channel, settings, rawRule) {
  const missingPermissions = getMissingBotPermissions(channel);
  if (missingPermissions.length > 0) return { ok: false, error: "BOT_PERM", missingPermissions };

  ensureStickyShape(rawRule);
  const oldId = rawRule.sticky.message_id;
  let newMessage;
  try {
    newMessage = await channel.send(buildStickyPayload(rawRule, guild));
  } catch (ex) {
    return { ok: false, error: "SEND_FAILED", message: ex?.message };
  }

  rawRule.sticky.message_id = newMessage.id;
  try {
    await settings.save();
  } catch (ex) {
    await deleteStickyMessage(channel, newMessage.id);
    rawRule.sticky.message_id = oldId || null;
    return { ok: false, error: "SAVE_FAILED", message: ex?.message };
  }

  if (oldId && oldId !== newMessage.id) await deleteStickyMessage(channel, oldId);
  return { ok: true, mode: getEffectiveStickyMode(rawRule), messageId: newMessage.id };
}

/**
 * Reconcile the stored sticky message with the current rule configuration.
 * Posts the new copy before deleting the previous copy so the sticky never vanishes.
 * @param {import("discord.js").Guild} guild
 * @param {object} settings
 * @param {string} channelId
 */
async function syncStickyForChannel(guild, settings, channelId) {
  cancelTimer(channelId);
  return runExclusive(channelId, async () => {
    const channel =
      guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel || !isRuleChannel(channel)) return { ok: false, error: "CHANNEL_MISSING" };

    const rawRule = getRule(settings, channelId);
    if (!rawRule) return { ok: true, mode: "off" };
    ensureStickyShape(rawRule);

    const mode = getEffectiveStickyMode(rawRule);
    if (mode === "off") {
      if (rawRule.sticky.message_id) {
        await deleteStickyMessage(channel, rawRule.sticky.message_id);
        rawRule.sticky.message_id = null;
        await settings.save().catch(() => {});
      }
      return { ok: true, mode: "off" };
    }

    const result = await replaceSticky(guild, channel, settings, rawRule);
    if (result.ok) getState(channelId).lastPostedAt = Date.now();
    return result;
  });
}

async function runScheduledBump(client, channel) {
  const channelId = channel.id;
  const state = getState(channelId);
  await runExclusive(channelId, async () => {
    try {
      const guild = channel.guild;
      const liveChannel =
        guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
      if (!liveChannel || !isRuleChannel(liveChannel)) return;

      const settings = await getSettings(guild);
      const rawRule = getRule(settings, liveChannel.id);
      if (!rawRule || getEffectiveStickyMode(rawRule) === "off") return;

      const result = await replaceSticky(guild, liveChannel, settings, rawRule);
      if (result.ok) {
        state.lastPostedAt = Date.now();
      } else if (result.error !== "BOT_PERM") {
        client?.logger?.error?.(
          "channelSticky",
          new Error(`Failed to refresh sticky in ${liveChannel.id}: ${result.error} ${result.message || ""}`)
        );
      }
    } catch (ex) {
      client?.logger?.error?.("channelSticky", ex);
    }
  });
}

/**
 * Schedule a debounced sticky move after a human message in a rules channel
 * @param {object} client
 * @param {import("discord.js").GuildBasedChannel} channel
 * @param {object} settings
 */
function scheduleStickyBump(client, channel, settings) {
  if (!isRuleChannel(channel)) return false;
  const rawRule = getRule(settings, channel.id);
  if (!rawRule || getEffectiveStickyMode(rawRule) === "off") return false;

  const state = getState(channel.id);
  if (state.timer) return true;

  const elapsed = Date.now() - (state.lastPostedAt || 0);
  const delay = Math.max(DEBOUNCE_MS, MIN_INTERVAL_MS - elapsed);
  state.timer = setTimeout(() => {
    state.timer = null;
    runScheduledBump(client, channel).catch(() => {});
  }, Math.max(0, delay));
  state.timer.unref?.();
  return true;
}

/**
 * Clear in-memory timers for a deleted channel
 * @param {string} channelId
 */
function cleanupStickyState(channelId) {
  cancelTimer(channelId);
  schedulerState.delete(channelId);
}

/**
 * Handle deletion of a sticky message (manual delete or purge). Returns true when the message was a sticky.
 * @param {object} client
 * @param {import("discord.js").Message|import("discord.js").PartialMessage} message
 */
async function handleStickyMessageDelete(client, message) {
  if (!message?.guild) return false;
  if (consumeStickySelfDelete(message.id)) return true;

  const channelId = message.channelId || message.channel?.id;
  if (!channelId) return false;
  const knownChannel = message.channel || message.guild.channels.cache.get(channelId);
  if (knownChannel && !isRuleChannel(knownChannel)) return false;

  return runExclusive(channelId, async () => {
    if (consumeStickySelfDelete(message.id)) return true;
    const channel =
      message.guild.channels.cache.get(channelId) ||
      message.channel ||
      (await message.guild.channels.fetch(channelId).catch(() => null));
    if (!isRuleChannel(channel)) return false;

    const settings = await getSettings(message.guild);
    const rawRule = getRule(settings, channelId);
    if (!rawRule?.sticky?.message_id || rawRule.sticky.message_id !== message.id) return false;

    rawRule.sticky.message_id = null;
    await settings.save().catch(() => {});
    if (getEffectiveStickyMode(rawRule) !== "off") scheduleStickyBump(client, channel, settings);
    return true;
  });
}

/**
 * Restore a sticky removed by a bulk purge
 * @param {object} client
 * @param {import("discord.js").Collection<string, import("discord.js").Message|import("discord.js").PartialMessage>} messages
 * @param {import("discord.js").GuildBasedChannel} channel
 */
async function handleStickyBulkDelete(client, messages, channel) {
  if (!channel?.guild || !isRuleChannel(channel) || !messages) return false;

  return runExclusive(channel.id, async () => {
    const settings = await getSettings(channel.guild);
    const rawRule = getRule(settings, channel.id);
    const stickyId = rawRule?.sticky?.message_id;
    if (!stickyId) return false;

    const removedSticky = messages.has?.(stickyId) ?? [...messages.values()].some((entry) => entry?.id === stickyId);
    if (!removedSticky) return false;

    rawRule.sticky.message_id = null;
    await settings.save().catch(() => {});
    if (getEffectiveStickyMode(rawRule) !== "off") scheduleStickyBump(client, channel, settings);
    return true;
  });
}

module.exports = {
  DEBOUNCE_MS,
  MIN_INTERVAL_MS,
  buildStickyPayload,
  scheduleStickyBump,
  syncStickyForChannel,
  handleStickyMessageDelete,
  handleStickyBulkDelete,
  cleanupStickyState,
  consumeStickySelfDelete,
};
