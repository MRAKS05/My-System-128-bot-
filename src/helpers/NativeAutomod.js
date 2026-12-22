const {
  AutoModerationActionType,
  AutoModerationRuleEventType,
  AutoModerationRuleKeywordPresetType,
  AutoModerationRuleTriggerType,
} = require("discord.js");
const WarnSystem = require("@helpers/WarnSystem");

const RULE_PREFIX = "System 128 · ";
const NATIVE_TIMEOUT_SECONDS = 24 * 60 * 60;

const PRESET_MAP = {
  PROFANITY: AutoModerationRuleKeywordPresetType.Profanity,
  SEXUAL_CONTENT: AutoModerationRuleKeywordPresetType.SexualContent,
  SLURS: AutoModerationRuleKeywordPresetType.Slurs,
};

const BLOCK_MESSAGE = "`SYSTEM 128 // AUTOMOD` — transmission blocked by filter.";

const buildRule = (name, triggerType, triggerMetadata, actions, exemptRoles, exemptChannels, eventType) => ({
  name: RULE_PREFIX + name,
  eventType: eventType ?? AutoModerationRuleEventType.MessageSend,
  triggerType,
  triggerMetadata,
  actions,
  enabled: true,
  exemptRoles,
  exemptChannels,
});

const normalizeSignature = (rule) => {
  const meta = rule.triggerMetadata || {};
  const actions = (rule.actions || [])
    .map((action) => {
      const metadata = action.metadata || {};
      const cleanMeta = {};
      const channelId = metadata.channelId || metadata.channel;
      if (channelId) cleanMeta.channelId = String(channelId);
      if (metadata.durationSeconds) cleanMeta.durationSeconds = metadata.durationSeconds;
      if (metadata.customMessage) cleanMeta.customMessage = metadata.customMessage;
      return { type: action.type, metadata: Object.keys(cleanMeta).length ? cleanMeta : undefined };
    })
    .sort((a, b) => a.type - b.type);

  return JSON.stringify({
    enabled: rule.enabled !== false,
    eventType: rule.eventType ?? AutoModerationRuleEventType.MessageSend,
    triggerType: rule.triggerType,
    keywordFilter: [...(meta.keywordFilter || [])].sort(),
    regexPatterns: [...(meta.regexPatterns || [])].sort(),
    presets: [...(meta.presets || [])].sort(),
    allowList: [...(meta.allowList || [])].sort(),
    mentionTotalLimit: meta.mentionTotalLimit ?? null,
    mentionRaidProtectionEnabled: Boolean(meta.mentionRaidProtectionEnabled),
    actions,
    exemptRoles: [...(rule.exemptRoles || [])].sort(),
    exemptChannels: [...(rule.exemptChannels || [])].sort(),
  });
};

/**
 * Build the native Discord AutoMod rules that mirror the bot's automod config
 * @param {object} settings
 * @param {import("discord.js").Guild} guild
 */
function buildDesiredRules(settings, guild) {
  const automod = settings.automod || {};
  // Derive native timeout behavior from the automod ladder (any TIMEOUT rule, or the
  // final rule's action) rather than the deprecated max_warn/automod.action fields.
  // Native Discord AutoMod actions run immediately when triggered and do NOT increment
  // the bot's automod strike counter (see plan §9 for optional native event counting).
  const ladder = WarnSystem.getLadder(settings, "automod");
  const lastRule = ladder.length ? ladder[ladder.length - 1] : null;
  const sharedAction = String(
    ladder.some((rule) => String(rule.action).toUpperCase() === "TIMEOUT")
      ? "TIMEOUT"
      : lastRule?.action || automod.action || "TIMEOUT"
  ).toUpperCase();
  const alertChannelId = settings.modlog_channel && guild.channels.cache.has(settings.modlog_channel)
    ? settings.modlog_channel
    : null;

  const exemptRoles = [...new Set(automod.ignored_roles || [])].slice(0, 20);
  const exemptChannels = [...new Set([...(automod.wh_channels || []), ...(automod.ignored_channels || [])])].slice(0, 50);

  const buildActions = (allowTimeout) => {
    const actions = [
      {
        type: AutoModerationActionType.BlockMessage,
        metadata: { customMessage: BLOCK_MESSAGE },
      },
    ];
    if (alertChannelId) {
      actions.push({
        type: AutoModerationActionType.SendAlertMessage,
        metadata: { channel: alertChannelId },
      });
    }
    if (allowTimeout && sharedAction === "TIMEOUT") {
      actions.push({
        type: AutoModerationActionType.Timeout,
        metadata: { durationSeconds: NATIVE_TIMEOUT_SECONDS },
      });
    }
    return actions;
  };

  const desired = [];

  const badwords = [...new Set((automod.badwords || []).map((word) => String(word || "").trim()).filter(Boolean))]
    .map((word) => word.slice(0, 60))
    .slice(0, 1000);
  if (badwords.length > 0) {
    desired.push(
      buildRule(
        "Bad Words",
        AutoModerationRuleTriggerType.Keyword,
        { keywordFilter: badwords },
        buildActions(true),
        exemptRoles,
        exemptChannels
      )
    );
  }

  const presets = [
    ...new Set(
      (automod.native_presets || [])
        .map((preset) => PRESET_MAP[String(preset || "").toUpperCase()])
        .filter(Boolean)
    ),
  ];
  if (presets.length > 0) {
    desired.push(
      buildRule(
        "Flagged Words",
        AutoModerationRuleTriggerType.KeywordPreset,
        { presets },
        buildActions(false),
        exemptRoles,
        exemptChannels
      )
    );
  }

  const mentionLimit = Number(automod.anti_massmention || 0);
  if (mentionLimit > 0) {
    desired.push(
      buildRule(
        "Mention Spam",
        AutoModerationRuleTriggerType.MentionSpam,
        {
          mentionTotalLimit: Math.min(Math.max(Math.trunc(mentionLimit), 1), 50),
          mentionRaidProtectionEnabled: true,
        },
        buildActions(true),
        exemptRoles,
        exemptChannels
      )
    );
  }

  if (automod.anti_spam) {
    desired.push(
      buildRule(
        "Spam Content",
        AutoModerationRuleTriggerType.Spam,
        undefined,
        buildActions(false),
        exemptRoles,
        exemptChannels
      )
    );
  }

  return desired;
}

/**
 * Sync bot-configured rules to Discord's native AutoMod. Only manages rules
 * prefixed with "System 128 · " and leaves any admin-created rules untouched.
 * @param {import("discord.js").Guild} guild
 * @param {object} settings
 */
async function syncNativeAutomod(guild, settings, { requireExisting = false } = {}) {
  if (!guild || !settings?.automod) return { ok: false, reason: "missing_data" };

  const me = guild.members.me;
  if (!me?.permissions.has("ManageGuild")) {
    return { ok: false, reason: "missing_permissions" };
  }

  try {
    const existing = await guild.autoModerationRules.fetch();
    if (requireExisting && existing.size === 0) {
      return { ok: true, skipped: true, created: 0, updated: 0, removed: 0 };
    }

    const managed = existing.filter((rule) => rule.name.startsWith(RULE_PREFIX));
    const desired = buildDesiredRules(settings, guild);
    const singleTriggerTypes = new Set([
      AutoModerationRuleTriggerType.KeywordPreset,
      AutoModerationRuleTriggerType.MentionSpam,
      AutoModerationRuleTriggerType.Spam,
    ]);

    const result = { ok: true, created: 0, updated: 0, removed: 0 };

    for (const payload of desired) {
      const current = singleTriggerTypes.has(payload.triggerType)
        ? existing.find(
            (rule) =>
              rule.triggerType === payload.triggerType &&
              rule.eventType === (payload.eventType ?? AutoModerationRuleEventType.MessageSend)
          )
        : managed.find((rule) => rule.name === payload.name);

      if (!current) {
        await guild.autoModerationRules.create(payload);
        result.created += 1;
        continue;
      }

      const nextPayload =
        singleTriggerTypes.has(payload.triggerType) && current.name !== payload.name
          ? { ...payload, name: current.name }
          : payload;
      if (normalizeSignature(current) !== normalizeSignature(nextPayload)) {
        await guild.autoModerationRules.edit(current.id, nextPayload);
        result.updated += 1;
      }
    }

    // Remove only bot-managed rules that are no longer desired; never touch admin-created rules.
    for (const rule of managed) {
      const stillDesired =
        desired.some((payload) => payload.name === rule.name) ||
        (singleTriggerTypes.has(rule.triggerType) &&
          desired.some((payload) => payload.triggerType === rule.triggerType));
      if (stillDesired) continue;
      await guild.autoModerationRules.delete(rule.id).catch(() => {});
      result.removed += 1;
    }

    return result;
  } catch (ex) {
    return { ok: false, reason: "error", error: ex?.message || String(ex) };
  }
}

function formatSyncResult(result) {
  if (!result) return "";
  if (result.ok) {
    if (result.skipped) return "Native AutoMod not set up on this server — skipped.";
    const parts = [];
    if (result.created) parts.push(`created ${result.created}`);
    if (result.updated) parts.push(`updated ${result.updated}`);
    if (result.removed) parts.push(`removed ${result.removed}`);
    return parts.length ? `Native AutoMod synced (${parts.join(", ")}).` : "Native AutoMod already in sync.";
  }
  if (result.reason === "missing_permissions") {
    return "Native AutoMod not synced — I need the **Manage Server** permission.";
  }
  if (result.reason === "error") {
    return `Native AutoMod sync failed: ${result.error}`;
  }
  return "";
}

module.exports = {
  syncNativeAutomod,
  formatSyncResult,
};
