const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { EMBED_COLORS, AUTOMOD } = require("@root/config");
const { getWarningLogs } = require("@schemas/ModLog");
const { getAutoModLogs } = require("@schemas/AutomodLogs");
const WarnSystem = require("@helpers/WarnSystem");
const { accentCard, buildV2Payload, editV2 } = require("@helpers/Cards");

const MAX_PATH = 1024;
const MAX_LIST = 1600;
const VIEW_TIMEOUT_MS = 5 * 60 * 1000;
const VIEW_IDS = {
  overview: "warn_view:overview",
  escalation: "warn_view:escalation",
  activity: "warn_view:activity",
};
const VIEW_LABELS = {
  overview: "Overview",
  escalation: "Escalation Path",
  activity: "Recent Activity",
};

function timestamp(date) {
  const value = date ? new Date(date).getTime() : NaN;
  if (!Number.isFinite(value)) return "unknown date";
  return `<t:${Math.floor(value / 1000)}:R>`;
}

function trim(text, max) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, Math.max(0, max - 1))}…` : value;
}

function clean(text, max = 1000) {
  return trim(String(text ?? "").replace(/\s+/g, " ").trim(), max);
}

function adminLabel(admin) {
  return clean(admin?.tag || admin?.username || admin?.id || "Unknown", 32);
}

function formatPath(rules, empty = "No escalation path configured.") {
  if (!Array.isArray(rules) || rules.length === 0) return `-# ${empty}`;
  return trim(
    rules
      .map((rule) => `\`${String(rule.limit).padStart(2, "0")}\` **${WarnSystem.formatRule(rule)}**`)
      .join("\n"),
    MAX_PATH
  );
}

function formatNextLine(next, pool) {
  if (!next) return "-# No further automatic punishments configured.";
  const config = WarnSystem.POOLS[pool];
  const unit = config?.unit || "warning";
  const remaining = Math.max(0, Number(next.remaining || 0));
  return `**${remaining}** more ${unit}${remaining === 1 ? "" : "s"} → **${WarnSystem.formatRule(next)}**`;
}

function formatUpcoming(result, pool) {
  const config = WarnSystem.POOLS[pool];
  const unit = config?.unit || "warning";
  const lines = [formatNextLine(result.next, pool)];
  for (const step of (result.upcoming || []).slice(1, 3)) {
    const remaining = Math.max(0, Number(step.remaining || 0));
    lines.push(`-# Then ${remaining} more ${unit}${remaining === 1 ? "" : "s"} → ${WarnSystem.formatRule(step)}`);
  }
  return lines.join("\n");
}

function formatTriggers(triggerFields) {
  const parts = (triggerFields || [])
    .filter((field) => field?.name && field?.value !== undefined)
    .slice(0, 8)
    .map((field) => `**${clean(field.name, 40)}** ${clean(field.value, 90)}`);
  return trim(parts.join(" · "), 900);
}

function formatRecentManual(logs, limit = 5) {
  const recent = [...(logs || [])].slice(-limit).reverse();
  if (!recent.length) return "-# No manual warnings recorded.";
  return trim(
    recent
      .map((warning) => {
        const reason = clean(warning.reason || "No reason provided", 90);
        return `• ${reason} — ${adminLabel(warning.admin)} · ${timestamp(warning.created_at)}`;
      })
      .join("\n"),
    1000
  );
}

function formatRecentAutomod(logs, limit = 5) {
  const recent = [...(logs || [])].slice(-limit).reverse();
  if (!recent.length) return "-# No automod strikes recorded.";
  return trim(
    recent
      .map((log) => {
        const reason = clean(log.reason || "Automod violation", 80);
        const strikes = log.strikes ? ` **(+${log.strikes})**` : "";
        const content = log.content ? ` · "${clean(log.content, 50)}"` : "";
        return `• ${reason}${strikes}${content} · ${timestamp(log.created_at)}`;
      })
      .join("\n"),
    1000
  );
}

function formatManualList(logs) {
  const list = [...(logs || [])];
  if (!list.length) return "-# No manual warnings recorded.";
  return list
    .map((warning, index) => {
      const reason = clean(warning.reason || "No reason provided", 160);
      return `\`${String(index + 1).padStart(2, "0")}\` ${reason} — ${adminLabel(warning.admin)} · ${timestamp(
        warning.created_at
      )}`;
    })
    .join("\n");
}

function formatAutomodList(logs) {
  const list = [...(logs || [])];
  if (!list.length) return "-# No automod strikes recorded.";
  return list
    .map((log, index) => {
      const reason = clean(log.reason || "Automod violation", 90);
      const strikes = log.strikes ? ` **(+${log.strikes})**` : "";
      const content = log.content ? ` · "${clean(log.content, 60)}"` : "";
      return `\`${String(index + 1).padStart(2, "0")}\` ${reason}${strikes}${content} · ${timestamp(log.created_at)}`;
    })
    .join("\n");
}

function formatStatusNext(status, pool) {
  if (!status?.next) return "-# No further automatic steps.";
  const config = WarnSystem.POOLS[pool];
  const unit = config?.unit || "warning";
  const remaining = Math.max(0, Number(status.next.remaining || 0));
  return `-# Next · **${remaining}** more ${unit}${remaining === 1 ? "" : "s"} → **${WarnSystem.formatRule(
    status.next
  )}**`;
}

function buildNoticeCard({ guild, target, pool, result, reason, triggerFields = [], content }) {
  const isAutomod = pool === "automod";
  const user = target?.user ?? target;
  const otherPool = isAutomod ? "manual" : "automod";
  const otherCount = Number(result.counts?.[otherPool] || 0);
  const otherLabel = isAutomod ? "Manual warnings" : "Automod strikes";
  const metaParts = [
    clean(guild.name, 80),
    `${isAutomod ? "Automod strikes" : "Manual warnings"} **${result.total}**`,
  ];
  if (otherCount > 0) metaParts.push(`${otherLabel} **${otherCount}**`);

  const body = [];
  if (isAutomod) {
    const triggerText = formatTriggers(triggerFields);
    if (triggerText) body.push(`> **Triggered by** · ${triggerText}`);
    if (content) body.push(`> **Content** · "${clean(content, 300)}"`);
  } else {
    body.push(`> **Reason** · ${clean(reason || "No reason provided", 1000)}`);
  }
  body.push(`-# ${metaParts.join(" • ")}`);

  return accentCard({
    accent: isAutomod ? AUTOMOD.DM_EMBED || EMBED_COLORS.BOT_EMBED : EMBED_COLORS.WARNING,
    eyebrow: isAutomod ? "SYSTEM 128 // AUTOMOD" : "SYSTEM 128 // WARNING",
    heading: isAutomod ? "Message flagged" : "Warning issued",
    body,
    thumbnail: user?.displayAvatarURL?.({ size: 128 }) ?? guild.iconURL?.() ?? undefined,
    footer: "SYSTEM 128 // warning registry",
  });
}

function buildNextStepsCard({ guild, pool, result }) {
  const config = WarnSystem.POOLS[pool];
  const unit = config?.unit || "warning";
  const lines = [];
  if (result.applied) {
    lines.push(
      result.applied.ok
        ? `**Applied** · ${WarnSystem.formatRule(result.applied)}`
        : `**Escalation** · ${WarnSystem.formatRule(result.applied)} failed — staff notified`
    );
  }
  if (result.next) {
    const remaining = Math.max(0, Number(result.next.remaining || 0));
    lines.push(
      `**Next** · **${remaining}** more ${unit}${remaining === 1 ? "" : "s"} → **${WarnSystem.formatRule(result.next)}**`
    );
  } else {
    lines.push("**Next** · No further automatic punishments configured.");
  }
  lines.push("Use `/mywarnings` to view your full warning record and the full punishment path.");

  return accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // WARNING REGISTRY",
    heading: "What happens next",
    body: lines,
    thumbnail: guild.iconURL?.() ?? undefined,
    footer: "SYSTEM 128 // warning registry",
  });
}

async function notifyManualWarning({ guild, target, result, reason }) {
  const user = target?.user ?? target;
  if (!user?.send) return;
  const first = await user
    .send(buildV2Payload([buildNoticeCard({ guild, target, pool: "manual", result, reason })]))
    .then(() => true)
    .catch(() => false);
  if (!first) return;
  await user.send(buildV2Payload([buildNextStepsCard({ guild, pool: "manual", result })])).catch(() => {});
}

async function notifyAutomodViolation({ guild, target, result, reason, triggerFields = [], content }) {
  const user = target?.user ?? target;
  if (!user?.send) return;
  const first = await user
    .send(buildV2Payload([buildNoticeCard({ guild, target, pool: "automod", result, reason, triggerFields, content })]))
    .then(() => true)
    .catch(() => false);
  if (!first) return;
  await user.send(buildV2Payload([buildNextStepsCard({ guild, pool: "automod", result })])).catch(() => {});
}

function registryStatuses(settings, memberDb) {
  const manualCount = Number(memberDb?.manual_warnings || 0);
  const automodCount = Number(memberDb?.automod_warnings || 0);
  const manualStatus = WarnSystem.getPoolStatus(
    settings,
    "manual",
    manualCount,
    memberDb?.manual_escalation_applied || 0
  );
  const automodStatus = WarnSystem.getPoolStatus(
    settings,
    "automod",
    automodCount,
    memberDb?.automod_escalation_applied || 0
  );
  return { manualCount, automodCount, manualStatus, automodStatus };
}

function buildViewRow(activeView, disabled = false) {
  const buttons = Object.entries(VIEW_IDS).map(([view, customId]) =>
    new ButtonBuilder()
      .setCustomId(customId)
      .setLabel(VIEW_LABELS[view])
      .setStyle(view === activeView ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(disabled)
  );
  return new ActionRowBuilder().addComponents(...buttons);
}

async function buildWarningViewCard({ guild, target, settings, memberDb, view = "overview", disabled = false }) {
  const user = target?.user ?? target;
  const { manualCount, automodCount, manualStatus, automodStatus } = registryStatuses(settings, memberDb);
  const subtitle =
    view === "escalation" ? "escalation path" : view === "activity" ? "recent activity" : "member warning record";
  const body = [`-# ${clean(guild.name, 80)} • ${subtitle}`];

  if (view === "escalation") {
    body.push(`**Manual Escalation**\n${formatPath(manualStatus.ladder, "No manual escalation configured.")}`);
    body.push(`**Automod Escalation**\n${formatPath(automodStatus.ladder, "No automod escalation configured.")}`);
  } else if (view === "activity") {
    const [manualLogs, automodLogs] = await Promise.all([
      getWarningLogs(guild.id, user.id).catch(() => []),
      getAutoModLogs(guild.id, user.id).catch(() => []),
    ]);
    body.push(`**Manual Warnings**\n${formatRecentManual(manualLogs, 3)}`);
    body.push(`**Automod Strikes**\n${formatRecentAutomod(automodLogs, 3)}`);
  } else {
    body.push(`**Manual Warnings** · **${manualCount}**\n${formatStatusNext(manualStatus, "manual")}`);
    body.push(`**Automod Strikes** · **${automodCount}**\n${formatStatusNext(automodStatus, "automod")}`);
  }

  return accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // WARNING REGISTRY",
    heading: clean(user?.username || target?.displayName || "Member", 256),
    body,
    thumbnail: user?.displayAvatarURL?.({ size: 128 }) ?? guild.iconURL?.() ?? undefined,
    rows: [buildViewRow(view, disabled)],
    footer: "SYSTEM 128 // warning registry",
  });
}

async function buildWarningViewPayload(args) {
  const card = await buildWarningViewCard(args);
  return buildV2Payload([card]);
}

function startWarningViewCollector({ message, userId, guild, target, settings, memberDb, timeout = VIEW_TIMEOUT_MS }) {
  if (!message?.channel) return null;
  let activeView = "overview";
  const collector = message.channel.createMessageComponentCollector({
    filter: (component) => component.user?.id === userId && component.message?.id === message.id,
    time: timeout,
  });

  collector.on("collect", async (component) => {
    const view = component.customId?.startsWith("warn_view:") ? component.customId.slice("warn_view:".length) : null;
    if (!view || !VIEW_IDS[view]) return;
    activeView = view;

    await component.deferUpdate().catch(() => {});
    const card = await buildWarningViewCard({
      guild,
      target,
      settings,
      memberDb,
      view,
    }).catch(() => null);
    if (!card) return;
    await component.editReply(buildV2Payload([card])).catch(() => {});
  });

  collector.on("end", () => {
    buildWarningViewCard({ guild, target, settings, memberDb, view: activeView, disabled: true })
      .then((card) => (message?.edit ? editV2(message, [card]) : null))
      .catch(() => {});
  });

  return collector;
}

function buildPoolListPayload({ guild, target, pool, logs, settings, memberDb }) {
  const user = target?.user ?? target;
  const isAutomod = pool === "automod";
  const config = WarnSystem.POOLS[pool];
  const otherPool = isAutomod ? "manual" : "automod";
  const otherConfig = WarnSystem.POOLS[otherPool];
  const count = Number(memberDb?.[config.countField] || 0);
  const otherCount = Number(memberDb?.[otherConfig.countField] || 0);
  const status = WarnSystem.getPoolStatus(settings, pool, count, memberDb?.[config.markerField] || 0);
  const history = isAutomod ? formatAutomodList(logs) : formatManualList(logs);

  const body = [
    `-# ${clean(guild.name, 80)} • ${isAutomod ? "automod strikes" : "manual warnings"}`,
    `**Record** · **${count}** ${config.unit}${count === 1 ? "" : "s"} · ${otherConfig.unit}s: **${otherCount}**`,
    `**Up Next**\n${formatUpcoming({ next: status.next, upcoming: status.upcoming }, pool)}`,
    `**Escalation Path**\n${formatPath(status.ladder)}`,
    `**History**\n${trim(history, MAX_LIST)}`,
  ];

  const card = accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    eyebrow: `SYSTEM 128 // ${isAutomod ? "AUTOMOD STRIKES" : "MANUAL WARNINGS"}`,
    heading: clean(user?.username || target?.displayName || "Member", 256),
    body,
    thumbnail: user?.displayAvatarURL?.({ size: 128 }) ?? guild.iconURL?.() ?? undefined,
    footer: "SYSTEM 128 // warning registry",
  });

  return buildV2Payload([card]);
}

module.exports = {
  buildNoticeCard,
  buildNextStepsCard,
  notifyManualWarning,
  notifyAutomodViolation,
  buildWarningViewCard,
  buildWarningViewPayload,
  startWarningViewCollector,
  buildPoolListPayload,
  formatRecentManual,
  formatRecentAutomod,
};
