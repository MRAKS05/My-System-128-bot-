const { EmbedBuilder } = require("discord.js");
const { EMBED_COLORS, AUTOMOD } = require("@root/config");
const { getWarningLogs } = require("@schemas/ModLog");
const { getAutoModLogs } = require("@schemas/AutomodLogs");
const WarnSystem = require("@helpers/WarnSystem");

const MAX_FIELD = 1024;
const MAX_DESCRIPTION = 4096;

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

function botIcon(guild) {
  return guild?.client?.user?.displayAvatarURL?.({ size: 128 }) ?? guild?.iconURL?.() ?? undefined;
}

function footer(guild, text) {
  return { text, iconURL: guild?.iconURL?.() ?? undefined };
}

function formatPath(rules, empty = "No escalation path configured.") {
  if (!Array.isArray(rules) || rules.length === 0) return `-# ${empty}`;
  return trim(
    rules
      .map((rule) => `\`${String(rule.limit).padStart(2, "0")}\` **${WarnSystem.formatRule(rule)}**`)
      .join("  →  "),
    MAX_FIELD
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

function formatAppliedCompact(applied, pool) {
  if (!applied) return "-# No automatic action triggered.";
  const unit = WarnSystem.POOLS[pool]?.unit || "warning";
  if (applied.ok) {
    return `**${WarnSystem.formatRule(applied)}** applied\n-# Triggered at ${applied.limit} ${unit}${
      applied.limit === 1 ? "" : "s"
    }`;
  }
  return `-# **${WarnSystem.formatRule(applied)}** failed — staff notified.`;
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
    MAX_FIELD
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
    MAX_FIELD
  );
}

function formatManualList(logs) {
  const list = [...(logs || [])];
  if (!list.length) return "-# No manual warnings recorded.";
  return trim(
    list
      .map((warning, index) => {
        const reason = clean(warning.reason || "No reason provided", 160);
        return `\`${String(index + 1).padStart(2, "0")}\` ${reason} — ${adminLabel(warning.admin)} · ${timestamp(
          warning.created_at
        )}`;
      })
      .join("\n"),
    MAX_DESCRIPTION
  );
}

function formatAutomodList(logs) {
  const list = [...(logs || [])];
  if (!list.length) return "-# No automod strikes recorded.";
  return trim(
    list
      .map((log, index) => {
        const reason = clean(log.reason || "Automod violation", 90);
        const strikes = log.strikes ? ` **(+${log.strikes})**` : "";
        const content = log.content ? ` · "${clean(log.content, 60)}"` : "";
        return `\`${String(index + 1).padStart(2, "0")}\` ${reason}${strikes}${content} · ${timestamp(
          log.created_at
        )}`;
      })
      .join("\n"),
    MAX_DESCRIPTION
  );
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

function buildNoticeEmbed({
  guild,
  target,
  pool,
  result,
  settings,
  reason,
  recent,
  triggerFields = [],
  content,
}) {
  const isAutomod = pool === "automod";
  const user = target?.user ?? target;
  const ladder = result.ladder || WarnSystem.getLadder(settings, pool);
  const otherPool = isAutomod ? "manual" : "automod";
  const otherCount = Number(result.counts?.[otherPool] || 0);
  const otherUnit = WarnSystem.POOLS[otherPool].unit;
  const metaParts = [clean(guild.name, 80)];

  if (isAutomod) {
    metaParts.push(`Automod strikes **${result.total}**`);
    if (otherCount > 0) metaParts.push(`Manual warnings **${otherCount}**`);
  } else {
    metaParts.push(`Manual warnings **${result.total}**`);
    if (otherCount > 0) metaParts.push(`${otherUnit === "strike" ? "Automod strikes" : "Automod warnings"} **${otherCount}**`);
  }

  const descriptionLines = [];
  if (isAutomod) {
    const triggerText = formatTriggers(triggerFields);
    if (triggerText) descriptionLines.push(`> **Triggered by** · ${triggerText}`);
    if (content) descriptionLines.push(`> **Content** · "${clean(content, 300)}"`);
    if (descriptionLines.length) descriptionLines.push("");
  } else {
    descriptionLines.push(`> **Reason** · ${clean(reason || "No reason provided", 1000)}`);
    descriptionLines.push("");
  }
  descriptionLines.push(`-# ${metaParts.join(" • ")}`);

  const embed = new EmbedBuilder()
    .setColor(isAutomod ? AUTOMOD.DM_EMBED || EMBED_COLORS.BOT_EMBED : EMBED_COLORS.WARNING)
    .setAuthor({
      name: isAutomod ? "SYSTEM 128 // AUTOMOD INFRACTION" : "SYSTEM 128 // WARNING REGISTRY",
      iconURL: botIcon(guild),
    })
    .setTitle(isAutomod ? "Message Flagged" : "Conduct Flagged")
    .setDescription(trim(descriptionLines.join("\n"), MAX_DESCRIPTION))
    .addFields(
      {
        name: "Enforcement",
        value: trim(formatAppliedCompact(result.applied, pool), MAX_FIELD),
        inline: true,
      },
      {
        name: "Up Next",
        value: trim(formatUpcoming(result, pool), MAX_FIELD),
        inline: true,
      },
      {
        name: "Escalation Path",
        value: formatPath(ladder),
        inline: false,
      },
      {
        name: isAutomod ? "Recent Automod Strikes" : "Recent Warnings",
        value: isAutomod ? formatRecentAutomod(recent) : formatRecentManual(recent),
        inline: false,
      }
    )
    .setFooter(footer(guild, "SYSTEM 128 // automated moderation"))
    .setTimestamp();

  const thumb = user?.displayAvatarURL?.({ size: 128 }) ?? guild.iconURL?.() ?? null;
  if (thumb) embed.setThumbnail(thumb);

  return embed;
}

async function notifyManualWarning({ guild, target, result, settings, reason }) {
  const user = target?.user ?? target;
  if (!user?.send) return;
  const logs = await getWarningLogs(guild.id, user.id).catch(() => []);
  const embed = buildNoticeEmbed({
    guild,
    target,
    pool: "manual",
    result,
    settings,
    reason,
    recent: logs,
  });
  await user.send({ embeds: [embed] }).catch(() => {});
}

async function notifyAutomodViolation({
  guild,
  target,
  result,
  settings,
  reason,
  triggerFields = [],
  content,
}) {
  const user = target?.user ?? target;
  if (!user?.send) return;
  const logs = await getAutoModLogs(guild.id, user.id).catch(() => []);
  const embed = buildNoticeEmbed({
    guild,
    target,
    pool: "automod",
    result,
    settings,
    reason,
    recent: logs,
    triggerFields,
    content,
  });
  await user.send({ embeds: [embed] }).catch(() => {});
}

async function buildMemberOverviewEmbed(guild, target, settings, memberDb) {
  const user = target?.user ?? target;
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

  const [manualLogs, automodLogs] = await Promise.all([
    getWarningLogs(guild.id, user.id).catch(() => []),
    getAutoModLogs(guild.id, user.id).catch(() => []),
  ]);

  const pathLines = [
    `**Manual** · ${formatPath(manualStatus.ladder, "None")}`,
    `**Automod** · ${formatPath(automodStatus.ladder, "None")}`,
  ];
  const activity = [
    "**Manual Warnings**",
    formatRecentManual(manualLogs, 3),
    "",
    "**Automod Strikes**",
    formatRecentAutomod(automodLogs, 3),
  ].join("\n");

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({
      name: "SYSTEM 128 // WARNING REGISTRY",
      iconURL: user.displayAvatarURL?.({ size: 128 }) ?? undefined,
    })
    .setTitle(user.username)
    .setDescription(`-# ${clean(guild.name, 80)} • member warning record`)
    .addFields(
      {
        name: "Manual Warnings",
        value: `**${manualCount}**\n${formatStatusNext(manualStatus, "manual")}`,
        inline: true,
      },
      {
        name: "Automod Strikes",
        value: `**${automodCount}**\n${formatStatusNext(automodStatus, "automod")}`,
        inline: true,
      },
      { name: "Escalation Path", value: trim(pathLines.join("\n"), MAX_FIELD), inline: false },
      { name: "Recent Activity", value: trim(activity, MAX_FIELD), inline: false }
    )
    .setFooter(footer(guild, "SYSTEM 128 // warning registry"))
    .setTimestamp();

  return embed;
}

function buildPoolListEmbed({ guild, target, pool, logs, settings, memberDb }) {
  const user = target?.user ?? target;
  const isAutomod = pool === "automod";
  const config = WarnSystem.POOLS[pool];
  const otherPool = isAutomod ? "manual" : "automod";
  const otherConfig = WarnSystem.POOLS[otherPool];
  const count = Number(memberDb?.[config.countField] || 0);
  const otherCount = Number(memberDb?.[otherConfig.countField] || 0);
  const status = WarnSystem.getPoolStatus(settings, pool, count, memberDb?.[config.markerField] || 0);

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({
      name: `SYSTEM 128 // ${isAutomod ? "AUTOMOD STRIKES" : "WARNING REGISTRY"}`,
      iconURL: user?.displayAvatarURL?.({ size: 128 }) ?? undefined,
    })
    .setTitle(`${user.username} · ${isAutomod ? "Automod Strikes" : "Manual Warnings"}`)
    .setDescription(isAutomod ? formatAutomodList(logs) : formatManualList(logs))
    .addFields(
      {
        name: "Record",
        value: `**${count}** ${config.unit}${count === 1 ? "" : "s"}\n-# ${otherConfig.unit}s: **${otherCount}**`,
        inline: true,
      },
      {
        name: "Up Next",
        value: trim(formatUpcoming({ next: status.next, upcoming: status.upcoming }, pool), MAX_FIELD),
        inline: true,
      },
      { name: "Escalation Path", value: formatPath(status.ladder), inline: false }
    )
    .setFooter(footer(guild, "SYSTEM 128 // warning registry"))
    .setTimestamp();

  const thumb = user?.displayAvatarURL?.({ size: 128 }) ?? null;
  if (thumb) embed.setThumbnail(thumb);

  return { embeds: [embed] };
}

module.exports = {
  buildNoticeEmbed,
  notifyManualWarning,
  notifyAutomodViolation,
  buildMemberOverviewEmbed,
  buildPoolListEmbed,
  formatRecentManual,
  formatRecentAutomod,
};
