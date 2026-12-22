const { EmbedBuilder } = require("discord.js");
const { EMBED_COLORS, AUTOMOD } = require("@root/config");
const { getWarningLogs } = require("@schemas/ModLog");
const { getAutoModLogs } = require("@schemas/AutomodLogs");
const WarnSystem = require("@helpers/WarnSystem");

const MAX_FIELD = 1024;

function timestamp(date) {
  const value = date ? new Date(date).getTime() : NaN;
  if (!Number.isFinite(value)) return "unknown date";
  return `<t:${Math.floor(value / 1000)}:R>`;
}

function trim(text, max) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, Math.max(0, max - 1))}…` : value;
}

function formatRecentManual(logs, limit = 5) {
  const recent = [...(logs || [])].slice(-limit).reverse();
  if (!recent.length) return "No manual warnings recorded.";
  return trim(
    recent
      .map((warning) => {
        const admin = warning.admin?.tag || warning.admin?.username || warning.admin?.id || "Unknown";
        const reason = String(warning.reason || "No reason provided").replace(/\n+/g, " ");
        return `• ${trim(reason, 90)} — ${admin} (${timestamp(warning.created_at)})`;
      })
      .join("\n"),
    MAX_FIELD
  );
}

function formatRecentAutomod(logs, limit = 5) {
  const recent = [...(logs || [])].slice(-limit).reverse();
  if (!recent.length) return "No automod strikes recorded.";
  return trim(
    recent
      .map((log) => {
        const reason = String(log.reason || "Automod violation").replace(/\n+/g, " · ");
        const content = log.content ? ` — "${trim(String(log.content).replace(/\n+/g, " "), 60)}"` : "";
        const strikes = log.strikes ? ` (+${log.strikes})` : "";
        return `• ${trim(reason, 90)}${strikes}${content} (${timestamp(log.created_at)})`;
      })
      .join("\n"),
    MAX_FIELD
  );
}

function formatUpcoming(result, pool) {
  const lines = [WarnSystem.formatNext(result.next, pool)];
  for (const step of (result.upcoming || []).slice(1, 3)) {
    lines.push(`Then: ${WarnSystem.formatNext(step, pool)}`);
  }
  return lines.join("\n");
}

function formatAppliedForUser(applied) {
  if (!applied) return "No punishment applied.";
  if (applied.ok) {
    return `**${WarnSystem.formatRule(applied)}** — triggered at ${applied.limit}.`;
  }
  return `**${WarnSystem.formatRule(applied)}** could not be applied automatically; staff have been notified.`;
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
  strikesAdded,
}) {
  const isAutomod = pool === "automod";
  const config = WarnSystem.POOLS[pool];
  const user = target?.user ?? target;
  const ladder = result.ladder || WarnSystem.getLadder(settings, pool);
  const otherPool = isAutomod ? "manual" : "automod";
  const otherCount = Number(result.counts?.[otherPool] || 0);

  const fields = [];
  for (const field of triggerFields.slice(0, 15)) {
    fields.push({ name: field.name, value: trim(field.value, MAX_FIELD), inline: field.inline ?? true });
  }

  const registryLines = [`${config.label} ${config.unit}s: **${result.total}**`];
  if (otherCount > 0) {
    registryLines.push(`${otherPool} ${WarnSystem.POOLS[otherPool].unit}s: **${otherCount}**`);
  }
  fields.push({ name: "REGISTRY", value: registryLines.join("\n"), inline: false });

  fields.push({
    name: isAutomod ? "RECENT AUTOMOD STRIKES" : "RECENT WARNINGS",
    value: isAutomod ? formatRecentAutomod(recent) : formatRecentManual(recent),
    inline: false,
  });
  fields.push({ name: "JUST APPLIED", value: formatAppliedForUser(result.applied), inline: false });
  fields.push({ name: "NEXT PUNISHMENT", value: trim(formatUpcoming(result, pool), MAX_FIELD), inline: false });
  fields.push({ name: "ESCALATION LADDER", value: trim(WarnSystem.formatLadder(ladder), MAX_FIELD), inline: false });

  const descriptionLines = [];
  if (isAutomod) {
    const added = Number(strikesAdded || result.delta || 1);
    descriptionLines.push("`SYSTEM 128 // INFRACTION LOGGED` — your transmission was flagged.");
    descriptionLines.push("");
    descriptionLines.push(`**Guild:** ${guild.name}`);
    descriptionLines.push(`**Added:** +${added} strike${added === 1 ? "" : "s"}`);
    if (content) descriptionLines.push(`**Content:** ${trim(String(content).replace(/\n+/g, " "), 300)}`);
  } else {
    descriptionLines.push("`SYSTEM 128 // WARNING LOGGED` — your conduct has been recorded.");
    descriptionLines.push("");
    descriptionLines.push(`**Guild:** ${guild.name}`);
    descriptionLines.push(`**Reason:** ${trim(reason || "No reason provided", 1000)}`);
  }

  const embed = new EmbedBuilder()
    .setColor(isAutomod ? AUTOMOD.DM_EMBED || EMBED_COLORS.BOT_EMBED : EMBED_COLORS.WARNING)
    .setAuthor({ name: isAutomod ? "SYSTEM 128 // AUTOMOD INFRACTION" : "SYSTEM 128 // WARNING REGISTRY" })
    .setDescription(descriptionLines.join("\n").slice(0, 4096))
    .setThumbnail(guild.iconURL() ?? user?.displayAvatarURL?.() ?? null)
    .addFields(fields)
    .setFooter({ text: isAutomod ? "SYSTEM 128 // AUTOMOD" : "SYSTEM 128 // WARNING REGISTRY" })
    .setTimestamp();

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
  strikesAdded,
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
    strikesAdded,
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

  const nextLine = (status, pool) => {
    const lines = [WarnSystem.formatNext(status.next, pool)];
    for (const step of status.upcoming.slice(1, 3)) {
      lines.push(`Then: ${WarnSystem.formatNext(step, pool)}`);
    }
    return lines.join("\n");
  };

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({
      name: `SYSTEM 128 // WARNING REGISTRY — ${user.username}`,
      iconURL: user.displayAvatarURL?.() ?? undefined,
    })
    .addFields(
      {
        name: "MANUAL WARNINGS",
        value: `**${manualCount}**\nNext: ${trim(nextLine(manualStatus, "manual"), 900)}`,
        inline: true,
      },
      {
        name: "AUTOMOD STRIKES",
        value: `**${automodCount}**\nNext: ${trim(nextLine(automodStatus, "automod"), 900)}`,
        inline: true,
      },
      {
        name: "MANUAL LADDER",
        value: trim(WarnSystem.formatLadder(manualStatus.ladder), MAX_FIELD),
        inline: false,
      },
      {
        name: "AUTOMOD LADDER",
        value: trim(WarnSystem.formatLadder(automodStatus.ladder), MAX_FIELD),
        inline: false,
      },
      {
        name: "RECENT WARNINGS",
        value: formatRecentManual(manualLogs),
        inline: false,
      },
      {
        name: "RECENT AUTOMOD STRIKES",
        value: formatRecentAutomod(automodLogs),
        inline: false,
      }
    )
    .setFooter({ text: "SYSTEM 128 // WARNING REGISTRY" })
    .setTimestamp();

  return embed;
}

module.exports = {
  buildNoticeEmbed,
  notifyManualWarning,
  notifyAutomodViolation,
  buildMemberOverviewEmbed,
  formatRecentManual,
  formatRecentAutomod,
};
