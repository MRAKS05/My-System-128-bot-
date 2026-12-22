const { EMBED_COLORS } = require("@root/config");
const { parseDuration, formatDuration } = require("@helpers/duration");
const { error } = require("@helpers/Logger");
const { accentCard, buildV2Payload } = require("@helpers/Cards");

const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 60 * 60 * 1000;
const DEFAULT_TEMPBAN_MS = 24 * 60 * 60 * 1000;

/**
 * Supported automatic punishment actions.
 * `duration` is "optional" for TIMEOUT/TEMPBAN and "none" for the rest.
 */
const ACTIONS = {
  TIMEOUT: {
    duration: "optional",
    defaultDuration: "1h",
    defaultMs: DEFAULT_TIMEOUT_MS,
    permission: "ModerateMembers",
    permissionMessage: "I do not have permission to timeout members.",
  },
  TEMPBAN: {
    duration: "optional",
    defaultDuration: "1d",
    defaultMs: DEFAULT_TEMPBAN_MS,
    permission: "BanMembers",
    permissionMessage: "I do not have permission to ban members.",
  },
  KICK: {
    duration: "none",
    permission: "KickMembers",
    permissionMessage: "I do not have permission to kick members.",
  },
  SOFTBAN: {
    duration: "none",
    permission: "BanMembers",
    permissionMessage: "I do not have permission to ban members.",
  },
  BAN: {
    duration: "none",
    permission: "BanMembers",
    permissionMessage: "I do not have permission to ban members.",
  },
  BANISH: {
    duration: "none",
    needsBanishRole: true,
    permission: "ManageRoles",
    permissionMessage: "I do not have permission to manage roles (banish).",
  },
};

const ACTION_NAMES = Object.keys(ACTIONS);

const POOLS = {
  manual: {
    key: "manual",
    label: "manual",
    unit: "warning",
    countField: "manual_warnings",
    markerField: "manual_escalation_applied",
    ladderField: "manual_escalation",
  },
  automod: {
    key: "automod",
    label: "automod",
    unit: "strike",
    countField: "automod_warnings",
    markerField: "automod_escalation_applied",
    ladderField: "automod_escalation",
  },
};

const POOL_NAMES = Object.keys(POOLS);

function normalizePool(pool) {
  const key = String(pool || "").toLowerCase();
  return POOLS[key] || null;
}

function getActionChoices() {
  return ACTION_NAMES.map((action) => ({ name: action, value: action }));
}

/**
 * Validate/normalize a rule duration for an action.
 * @param {string} action
 * @param {string} [durationInput]
 */
function normalizeRuleDuration(action, durationInput) {
  const spec = ACTIONS[action];
  if (!spec) return { ok: false, error: `Not a valid action. Action can be ${ACTION_NAMES.join("/")}.` };

  if (spec.duration !== "optional") {
    if (durationInput !== undefined && durationInput !== null && String(durationInput).trim() !== "") {
      return { ok: false, error: "Duration is only supported for TIMEOUT and TEMPBAN." };
    }
    return { ok: true, duration: null, ms: null };
  }

  const hasInput = durationInput !== undefined && durationInput !== null && String(durationInput).trim() !== "";
  const raw = hasInput ? String(durationInput).trim().toLowerCase() : spec.defaultDuration;
  let ms = parseDuration(raw);
  if (!ms) return { ok: false, error: "Invalid duration. Example: `30m`, `1h`, `1d`." };

  let duration = raw;
  if (action === "TIMEOUT" && ms > MAX_TIMEOUT_MS) {
    ms = MAX_TIMEOUT_MS;
    duration = formatDuration(ms);
  }
  return { ok: true, duration, ms };
}

/**
 * Validate a ladder rule
 * @param {{ limit: number|string, action: string, duration?: string }} rule
 */
function validateRule(rule) {
  if (!rule) return { ok: false, error: "Rule is required." };
  const limit = Number(rule.limit);
  if (!Number.isInteger(limit) || limit < 1) {
    return { ok: false, error: "Warnings count must be a valid number greater than 0." };
  }
  const action = String(rule.action || "").toUpperCase();
  if (!ACTIONS[action]) {
    return { ok: false, error: `Not a valid action. Action can be ${ACTION_NAMES.join("/")}.` };
  }
  const durationResult = normalizeRuleDuration(action, rule.duration);
  if (!durationResult.ok) return durationResult;

  const normalized = { limit, action };
  if (durationResult.duration) normalized.duration = durationResult.duration;
  return { ok: true, rule: normalized };
}

function normalizeLadder(rules) {
  const byLimit = new Map();
  for (const entry of Array.isArray(rules) ? rules : []) {
    const res = validateRule(entry);
    if (!res.ok) continue;
    byLimit.set(res.rule.limit, res.rule);
  }
  return [...byLimit.values()].sort((a, b) => a.limit - b.limit);
}

function deriveLegacyManual(settings) {
  const rules = [];
  const legacy = Array.isArray(settings?.warn_escalation) ? settings.warn_escalation : [];
  for (const entry of legacy) {
    const res = validateRule(entry);
    if (res.ok && !rules.some((rule) => rule.limit === res.rule.limit)) rules.push(res.rule);
  }

  const maxWarn = settings?.max_warn || {};
  const limit = Number(maxWarn.limit);
  const action = String(maxWarn.action || "TIMEOUT").toUpperCase();
  if (Number.isInteger(limit) && limit > 0 && ACTIONS[action] && !rules.some((rule) => rule.limit === limit)) {
    const res = validateRule({ limit, action });
    if (res.ok) rules.push(res.rule);
  }
  return rules.sort((a, b) => a.limit - b.limit);
}

function deriveLegacyAutomod(settings) {
  const automod = settings?.automod || {};
  const limit = Number(automod.strikes);
  const action = String(automod.action || "TIMEOUT").toUpperCase();
  if (!Number.isInteger(limit) || limit < 1 || !ACTIONS[action]) return [];
  const res = validateRule({ limit, action });
  return res.ok ? [res.rule] : [];
}

/**
 * One-time read migration from legacy max_warn/warn_escalation/automod fields to ladders.
 * Returns true if the settings document was changed and should be saved.
 * @param {object} settings
 */
function normalizeGuildLadders(settings) {
  if (!settings) return false;
  let changed = false;
  if (settings.manual_escalation === undefined || settings.manual_escalation === null) {
    settings.manual_escalation = deriveLegacyManual(settings);
    changed = true;
  }
  if (settings.automod_escalation === undefined || settings.automod_escalation === null) {
    settings.automod_escalation = deriveLegacyAutomod(settings);
    changed = true;
  }
  return changed;
}

/**
 * Return the configured ladder for a pool (normalized/sorted).
 * @param {object} settings
 * @param {"manual"|"automod"} pool
 */
function getLadder(settings, pool) {
  const config = normalizePool(pool);
  if (!config || !settings) return [];
  const raw = settings[config.ladderField];
  if (Array.isArray(raw)) return normalizeLadder(raw);
  if (config.key === "manual") return deriveLegacyManual(settings);
  return deriveLegacyAutomod(settings);
}

/**
 * Check whether the bot can perform an action in this guild.
 * @param {import("discord.js").Guild} guild
 * @param {string} action
 * @param {object} [settings]
 * @returns {string|null} error message or null when allowed
 */
function checkBotPermission(guild, action, settings) {
  const normalized = String(action || "").toUpperCase();
  const spec = ACTIONS[normalized];
  if (!spec) return `Not a valid action. Action can be ${ACTION_NAMES.join("/")}.`;

  const me = guild?.members?.me;
  if (!me) return "Bot member is unavailable.";
  if (spec.permission && !me.permissions.has(spec.permission)) return spec.permissionMessage;

  if (spec.needsBanishRole) {
    if (!settings?.banish_role) return "No banish role configured. Run `setup banish <role>` first.";
    const banishRole = guild.roles.cache.get(settings.banish_role);
    if (!banishRole) return "The configured banish role no longer exists. Re-run `setup banish <role>`.";
    if (banishRole.id === guild.id || banishRole.managed) {
      return "The configured banish role is invalid or managed. Re-run `setup banish <role>`.";
    }
    if (banishRole.position >= me.roles.highest.position) {
      return "The configured banish role is above my highest role.";
    }
  }
  return null;
}

function botCanPerform(guild, action, settings) {
  return checkBotPermission(guild, action, settings) === null;
}

/**
 * Upsert a rule into a pool ladder (does not save settings).
 * @param {import("discord.js").Guild} guild
 * @param {object} settings
 * @param {"manual"|"automod"} pool
 * @param {{ limit: number|string, action: string, duration?: string }} input
 */
function upsertRule(guild, settings, pool, input) {
  const config = normalizePool(pool);
  if (!config) return { ok: false, error: "Pool must be `manual` or `automod`." };

  const validation = validateRule(input);
  if (!validation.ok) return validation;

  const permError = checkBotPermission(guild, validation.rule.action, settings);
  if (permError) return { ok: false, error: permError };

  const rules = getLadder(settings, pool).slice();
  const index = rules.findIndex((rule) => Number(rule.limit) === validation.rule.limit);
  if (index >= 0) rules[index] = validation.rule;
  else rules.push(validation.rule);
  rules.sort((a, b) => a.limit - b.limit);

  settings[config.ladderField] = rules;
  return { ok: true, rule: validation.rule, rules };
}

function removeRule(settings, pool, limitInput) {
  const config = normalizePool(pool);
  if (!config) return { ok: false, error: "Pool must be `manual` or `automod`." };
  const limit = Number(limitInput);
  if (!Number.isInteger(limit) || limit < 1) {
    return { ok: false, error: "Warnings count must be a valid number greater than 0." };
  }
  const rules = getLadder(settings, pool);
  const filtered = rules.filter((rule) => Number(rule.limit) !== limit);
  if (filtered.length === rules.length) {
    return { ok: false, error: `No punishment configured at ${limit} ${config.unit}s in the ${pool} ladder.` };
  }
  settings[config.ladderField] = filtered;
  return { ok: true, rules: filtered };
}

function clearRules(settings, pool) {
  const config = normalizePool(pool);
  if (!config) return { ok: false, error: "Pool must be `manual` or `automod`." };
  const rules = getLadder(settings, pool);
  settings[config.ladderField] = [];
  return { ok: true, removed: rules.length, rules: [] };
}

function formatRule(rule) {
  if (!rule) return "";
  const action = String(rule.action || "").toUpperCase();
  const spec = ACTIONS[action];
  let duration = "";
  if (spec?.duration === "optional") {
    duration = rule.duration || spec.defaultDuration;
  }
  return `${action}${duration ? ` (${duration})` : ""}`;
}

function formatLadder(rules) {
  if (!Array.isArray(rules) || rules.length === 0) return "No escalation rules configured.";
  return rules.map((rule) => `${rule.limit} → ${formatRule(rule)}`).join("\n");
}

function formatNext(next, pool) {
  if (!next) return "No further automatic punishments configured.";
  const config = normalizePool(pool);
  const unit = config?.unit || "warning";
  const remaining = Math.max(0, Number(next.remaining || 0));
  return `${remaining} more ${unit}${remaining === 1 ? "" : "s"} → ${formatRule(next)}`;
}

function describeFailure(status) {
  switch (status) {
    case "MEMBER_PERM":
      return "moderator lacks permission or is below the target in the role hierarchy";
    case "BOT_PERM":
      return "I do not have permission or my role is too low to moderate that member";
    case "NOT_MEMBER":
      return "the target is not in the server (member-only action)";
    case "NO_BANISH_ROLE":
      return "no banish role is configured";
    case "INVALID_BANISH_ROLE":
      return "the configured banish role is invalid or managed";
    case "INVALID_ACTION":
      return "invalid action";
    default:
      return "the action failed (see logs)";
  }
}

function resolveDuration(action, durationInput) {
  const spec = ACTIONS[String(action || "").toUpperCase()];
  if (!spec || spec.duration !== "optional") return { duration: null, ms: null };
  const normalized = normalizeRuleDuration(String(action).toUpperCase(), durationInput);
  if (!normalized.ok) return { duration: spec.defaultDuration, ms: spec.defaultMs };
  return { duration: normalized.duration, ms: normalized.ms };
}

function buildNext(ladder, total, marker, failedRule = null) {
  if (failedRule) {
    const rest = ladder
      .filter((rule) => rule.limit > failedRule.limit)
      .map((rule) => ({ ...rule, remaining: Math.max(1, rule.limit - total) }));
    const upcoming = [{ ...failedRule, remaining: 1 }, ...rest];
    return { next: upcoming[0] || null, upcoming: upcoming.slice(0, 3) };
  }

  const future = ladder
    .filter((rule) => rule.limit > total && rule.limit > marker)
    .map((rule) => ({ ...rule, remaining: rule.limit - total }));
  return { next: future[0] || null, upcoming: future.slice(0, 3) };
}

/**
 * Sync the progress marker after a manual counter reduction (unwarn/clear).
 * Marker becomes the highest ladder threshold at or below the current count,
 * so a dropped threshold must be earned again before it can fire.
 * @param {object} memberDb
 * @param {"manual"|"automod"} pool
 * @param {object} settings
 */
function syncProgressMarker(memberDb, pool, settings) {
  const config = normalizePool(pool);
  if (!memberDb || !config) return 0;
  const count = Number(memberDb[config.countField] || 0);
  const ladder = getLadder(settings, pool);
  let marker = 0;
  for (const rule of ladder) {
    if (rule.limit <= count) marker = Math.max(marker, rule.limit);
    else break;
  }
  memberDb[config.markerField] = marker;
  return marker;
}

function getPoolStatus(settings, pool, count, marker) {
  const ladder = getLadder(settings, pool);
  const safeCount = Number(count || 0);
  const safeMarker = Number(marker || 0);
  const { next, upcoming } = buildNext(ladder, safeCount, safeMarker);
  return { ladder, next, upcoming };
}

async function logEscalationFailure(guild, settings, target, config, rule, total, failureMessage, reason) {
  if (!settings?.modlog_channel) return;
  const { sendLog } = require("@helpers/LogUtils");
  const user = target?.user ?? target;
  const card = accentCard({
    accent: EMBED_COLORS.ERROR,
    eyebrow: "SYSTEM 128 // ESCALATION FAILED",
    heading: "Automatic escalation failed",
    body: [
      "Automatic warning escalation could not be applied. The threshold was left unapplied and will retry on the next warning/strike.",
      `**Target** · ${user?.username || "Unknown"} [${user?.id || target?.id || "?"}]`,
      `**Pool** · ${config.label} • ${total} ${config.unit}${total === 1 ? "" : "s"}`,
      `**Rule** · ${rule.limit} → ${formatRule(rule)}`,
      `**Failure** · ${String(failureMessage || "Unknown failure").slice(0, 1000)}`,
      `**Reason** · ${String(reason || "No reason provided")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 1000)}`,
    ],
    thumbnail: user?.displayAvatarURL?.({ size: 128 }) ?? undefined,
    footer: "SYSTEM 128 // warning registry",
  });
  await sendLog(guild, settings.modlog_channel, buildV2Payload([card])).catch(() => {});
}

/**
 * Increment a warning pool and apply the highest crossed escalation rule.
 * Counts never reset when a punishment fires.
 * @param {import("discord.js").Guild} guild
 * @param {import("discord.js").GuildMember|import("discord.js").User} target
 * @param {"manual"|"automod"} pool
 * @param {number} delta
 * @param {object} settings
 * @param {string} [reason]
 */
async function applyWarning(guild, target, pool, delta, settings, reason) {
  const config = normalizePool(pool);
  if (!guild || !target || !config || !settings) return null;

  const amount = Number(delta);
  const step = Number.isFinite(amount) && amount > 0 ? Math.trunc(amount) : 1;

  const { getMember } = require("@schemas/Member");
  const memberDb = await getMember(guild.id, target.id);
  const before = Number(memberDb[config.countField] || 0);
  const total = before + step;
  memberDb[config.countField] = total;

  const ladder = getLadder(settings, config.key);
  let marker = Number(memberDb[config.markerField] || 0);
  const candidates = ladder.filter((rule) => rule.limit <= total && rule.limit > marker);
  const rule = candidates.length ? candidates[candidates.length - 1] : null;

  let applied = null;
  if (rule) {
    const ModUtils = require("@helpers/ModUtils");
    const resolved = resolveDuration(rule.action, rule.duration);
    const nextAfterSuccess = buildNext(ladder, total, rule.limit);
    const logData = {
      extraFields: [
        { name: "Pool", value: `${config.label} ${config.unit}s: ${total}`, inline: true },
        {
          name: "Next Punishment",
          value: nextAfterSuccess.next ? formatNext(nextAfterSuccess.next, config.key) : "None",
          inline: true,
        },
      ],
    };
    const autoReason = `${reason || "Warning escalation"} — auto: reached ${total} ${config.label} ${config.unit}${
      total === 1 ? "" : "s"
    } (${formatRule(rule)})`.slice(0, 500);

    let result;
    let explicitFailure = null;
    try {
      const permissionError = checkBotPermission(guild, rule.action, settings);
      if (permissionError) {
        explicitFailure = permissionError;
        result = "BOT_PERM";
      } else {
        result = await ModUtils.punish(guild, target, rule.action, {
          duration: resolved.ms,
          reason: autoReason,
          moderator: guild.members.me,
          logData,
        });
      }
    } catch (ex) {
      error("applyWarning.punish", ex);
      result = null;
    }

    const ok = Boolean(result) && typeof result !== "string";
    if (ok) {
      marker = rule.limit;
      memberDb[config.markerField] = marker;
      applied = {
        limit: rule.limit,
        action: rule.action,
        duration: rule.duration || null,
        durationMs: resolved.ms,
        status: "APPLIED",
        ok: true,
      };
    } else {
      const statusCode = typeof result === "string" ? result : "ERROR";
      const failureMessage = explicitFailure || describeFailure(statusCode);
      applied = {
        limit: rule.limit,
        action: rule.action,
        duration: rule.duration || null,
        durationMs: resolved.ms,
        status: statusCode,
        ok: false,
        message: failureMessage,
      };
      await logEscalationFailure(guild, settings, target, config, rule, total, failureMessage, reason).catch(() => {});
    }
  }

  await memberDb.save();

  const failedRule = applied && !applied.ok ? rule : null;
  const { next, upcoming } = buildNext(ladder, total, marker, failedRule);

  return {
    pool: config.key,
    delta: step,
    previous: before,
    total,
    marker: Number(memberDb[config.markerField] || 0),
    applied,
    next,
    upcoming,
    ladder,
    counts: {
      manual: Number(memberDb.manual_warnings || 0),
      automod: Number(memberDb.automod_warnings || 0),
    },
  };
}

module.exports = {
  ACTIONS,
  ACTION_NAMES,
  POOLS,
  POOL_NAMES,
  getActionChoices,
  validateRule,
  normalizeGuildLadders,
  getLadder,
  checkBotPermission,
  botCanPerform,
  upsertRule,
  removeRule,
  clearRules,
  formatRule,
  formatLadder,
  formatNext,
  describeFailure,
  resolveDuration,
  syncProgressMarker,
  getPoolStatus,
  applyWarning,
};
