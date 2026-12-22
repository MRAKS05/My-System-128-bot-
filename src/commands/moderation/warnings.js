const { EmbedBuilder, ApplicationCommandOptionType } = require("discord.js");
const { getWarningLogs, clearWarningLogs } = require("@schemas/ModLog");
const { getAutoModLogs, clearAutoModLogs } = require("@schemas/AutomodLogs");
const { getMember } = require("@schemas/Member");
const { EMBED_COLORS } = require("@root/config");
const WarnSystem = require("@helpers/WarnSystem");
const { buildMemberOverviewEmbed } = require("@helpers/WarnNotice");

const userOption = {
  name: "user",
  description: "the target member",
  type: ApplicationCommandOptionType.User,
  required: true,
};

const optionalUserOption = {
  name: "user",
  description: "the target member (default: yourself)",
  type: ApplicationCommandOptionType.User,
  required: false,
};

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "warnings",
  description: "list or clear user warnings",
  category: "MODERATION",
  userPermissions: ["KickMembers"],
  command: {
    enabled: true,
    minArgsCount: 1,
    subcommands: [
      {
        trigger: "list [member]",
        description: "list all manual warnings for a user",
      },
      {
        trigger: "automod <member>",
        description: "list all automod warnings for a user",
      },
      {
        trigger: "overview [member]",
        description: "show both warning pools and escalation status for a user",
      },
      {
        trigger: "clear <member>",
        description: "clear all manual warnings for a user",
      },
      {
        trigger: "clearautomod <member>",
        description: "clear all automod warnings for a user",
      },
    ],
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "list",
        description: "list all manual warnings for a user",
        type: ApplicationCommandOptionType.Subcommand,
        options: [userOption],
      },
      {
        name: "automod",
        description: "list all automod warnings for a user",
        type: ApplicationCommandOptionType.Subcommand,
        options: [userOption],
      },
      {
        name: "overview",
        description: "show both warning pools and escalation status",
        type: ApplicationCommandOptionType.Subcommand,
        options: [optionalUserOption],
      },
      {
        name: "clear",
        description: "clear all manual warnings for a user",
        type: ApplicationCommandOptionType.Subcommand,
        options: [userOption],
      },
      {
        name: "clearautomod",
        description: "clear only automod warnings for a user",
        type: ApplicationCommandOptionType.Subcommand,
        options: [userOption],
      },
    ],
  },

  async messageRun(message, args, data) {
    const settings = data?.settings;
    const sub = args[0]?.toLowerCase();
    let response = "";

    if (sub === "list") {
      const target = (await message.guild.resolveMember(args[1], true)) || message.member;
      if (!target) return message.safeReply(`No user found matching ${args[1]}`);
      response = await listWarnings(target, message.guildId, settings);
    } else if (sub === "automod") {
      const target = args[1]
        ? await message.guild.resolveMember(args[1], true)
        : message.member;
      if (!target) return message.safeReply(`No user found matching ${args[1]}`);
      response = await listAutomodWarnings(target, message.guildId, settings);
    } else if (sub === "overview") {
      const target = args[1]
        ? await message.guild.resolveMember(args[1], true)
        : message.member;
      if (!target) return message.safeReply(`No user found matching ${args[1]}`);
      response = await overviewWarnings(target, message.guild, settings);
    } else if (sub === "clear") {
      const target = await message.guild.resolveMember(args[1], true);
      if (!target) return message.safeReply(`No user found matching ${args[1]}`);
      response = await clearWarnings(target, message.guildId, settings);
    } else if (sub === "clearautomod") {
      const target = await message.guild.resolveMember(args[1], true);
      if (!target) return message.safeReply(`No user found matching ${args[1]}`);
      response = await clearAutomodWarnings(target, message.guildId, settings);
    } else {
      response = `Invalid subcommand ${sub}`;
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const settings = data?.settings;
    const sub = interaction.options.getSubcommand();
    const user = interaction.options.getUser("user");

    let target;
    if (sub === "overview" && !user) {
      target = interaction.member;
    } else {
      const resolvedUser = user || interaction.user;
      target = await interaction.guild.members.fetch(resolvedUser.id).catch(() => null);
      if (!target) {
        return interaction.followUp(`No user found matching ${resolvedUser.tag || resolvedUser.username}`);
      }
    }

    let response = "";
    if (sub === "list") {
      response = await listWarnings(target, interaction.guildId, settings);
    } else if (sub === "automod") {
      response = await listAutomodWarnings(target, interaction.guildId, settings);
    } else if (sub === "overview") {
      response = await overviewWarnings(target, interaction.guild, settings);
    } else if (sub === "clear") {
      response = await clearWarnings(target, interaction.guildId, settings);
    } else if (sub === "clearautomod") {
      response = await clearAutomodWarnings(target, interaction.guildId, settings);
    } else {
      response = `Invalid subcommand ${sub}`;
    }

    await interaction.followUp(response);
  },
};

function buildNextText(settings, memberDb, pool) {
  const config = WarnSystem.POOLS[pool];
  const count = Number(memberDb[config.countField] || 0);
  const status = WarnSystem.getPoolStatus(settings, pool, count, memberDb[config.markerField] || 0);
  const lines = [WarnSystem.formatNext(status.next, pool)];
  for (const step of status.upcoming.slice(1, 3)) {
    lines.push(`Then: ${WarnSystem.formatNext(step, pool)}`);
  }
  return { count, status, nextText: lines.join("\n") };
}

async function listWarnings(target, guildId, settings) {
  if (!target) return "No user provided";
  if (target.user.bot) return "Bots don't have warnings";

  const warnings = await getWarningLogs(guildId, target.id);
  const memberDb = await getMember(guildId, target.id);
  const manual = buildNextText(settings, memberDb, "manual");
  const automodCount = Number(memberDb.automod_warnings || 0);

  const acc = warnings.length
    ? warnings
        .map((warning, i) => {
          const admin = warning.admin?.tag || warning.admin?.username || warning.admin?.id || "Unknown";
          return `${i + 1}. ${warning.reason} [By ${admin}]`;
        })
        .join("\n")
        .slice(0, 4000)
    : "No manual warnings recorded.";

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: `${target.user.username}'s manual warnings (${manual.count} total)` })
    .setDescription(acc)
    .addFields(
      {
        name: "REGISTRY",
        value: `Manual warnings: **${manual.count}**\nAutomod strikes: **${automodCount}**`,
        inline: true,
      },
      { name: "NEXT PUNISHMENT", value: manual.nextText.slice(0, 1024), inline: false },
      { name: "MANUAL LADDER", value: WarnSystem.formatLadder(manual.status.ladder).slice(0, 1024), inline: false }
    );

  return { embeds: [embed] };
}

async function listAutomodWarnings(target, guildId, settings) {
  if (!target) return "No user provided";
  if (target.user.bot) return "Bots don't have warnings";

  const logs = await getAutoModLogs(guildId, target.id);
  const memberDb = await getMember(guildId, target.id);
  const automod = buildNextText(settings, memberDb, "automod");
  const manualCount = Number(memberDb.manual_warnings || 0);

  const acc = logs.length
    ? logs
        .map((log, i) => {
          const reason = String(log.reason || "Automod violation").replace(/\n+/g, " · ");
          const content = log.content ? ` — "${String(log.content).slice(0, 80)}"` : "";
          const strikes = log.strikes ? ` (+${log.strikes} strike${log.strikes === 1 ? "" : "s"})` : "";
          return `${i + 1}. ${reason}${strikes}${content}`;
        })
        .join("\n")
        .slice(0, 4000)
    : "No automod strikes recorded.";

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: `${target.user.username}'s automod strikes (${automod.count} total)` })
    .setDescription(acc)
    .addFields(
      {
        name: "REGISTRY",
        value: `Automod strikes: **${automod.count}**\nManual warnings: **${manualCount}**`,
        inline: true,
      },
      { name: "NEXT PUNISHMENT", value: automod.nextText.slice(0, 1024), inline: false },
      { name: "AUTOMOD LADDER", value: WarnSystem.formatLadder(automod.status.ladder).slice(0, 1024), inline: false }
    );

  return { embeds: [embed] };
}

async function overviewWarnings(target, guild, settings) {
  if (!target) return "No user provided";
  if (target.user.bot) return "Bots don't have warnings";

  const memberDb = await getMember(guild.id, target.id);
  const embed = await buildMemberOverviewEmbed(guild, target, settings, memberDb);
  return { embeds: [embed] };
}

async function clearWarnings(target, guildId, settings) {
  if (!target) return "No user provided";
  if (target.user.bot) return "Bots don't have warnings";

  const memberDb = await getMember(guildId, target.id);
  memberDb.manual_warnings = 0;
  WarnSystem.syncProgressMarker(memberDb, "manual", settings);
  await memberDb.save();

  await clearWarningLogs(guildId, target.id);
  return `${target.user.username}'s manual warnings have been cleared (automod strikes unchanged)`;
}

async function clearAutomodWarnings(target, guildId, settings) {
  if (!target) return "No user provided";
  if (target.user.bot) return "Bots don't have warnings";

  const memberDb = await getMember(guildId, target.id);
  memberDb.automod_warnings = 0;
  WarnSystem.syncProgressMarker(memberDb, "automod", settings);
  await memberDb.save();

  await clearAutoModLogs(guildId, target.id);
  return `${target.user.username}'s automod strikes have been cleared (manual warnings unchanged)`;
}
