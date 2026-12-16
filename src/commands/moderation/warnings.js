const { EmbedBuilder, ApplicationCommandOptionType } = require("discord.js");
const { getWarningLogs, clearWarningLogs } = require("@schemas/ModLog");
const { getAutoModLogs, clearAutoModLogs } = require("@schemas/AutomodLogs");
const { getMember } = require("@schemas/Member");
const { EMBED_COLORS } = require("@root/config");

const userOption = {
  name: "user",
  description: "the target member",
  type: ApplicationCommandOptionType.User,
  required: true,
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
        trigger: "clear <member>",
        description: "clear all warnings for a user",
      },
      {
        trigger: "automod <member>",
        description: "list all automod warnings for a user",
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
        name: "clear",
        description: "clear all warnings (manual and automod) for a user",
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

  async messageRun(message, args) {
    const sub = args[0]?.toLowerCase();
    let response = "";

    if (sub === "list") {
      const target = (await message.guild.resolveMember(args[1], true)) || message.member;
      if (!target) return message.safeReply(`No user found matching ${args[1]}`);
      response = await listWarnings(target, message.guildId);
    } else if (sub === "automod") {
      const target = await message.guild.resolveMember(args[1], true);
      if (!target) return message.safeReply(`No user found matching ${args[1]}`);
      response = await listAutomodWarnings(target, message.guildId);
    } else if (sub === "clear") {
      const target = await message.guild.resolveMember(args[1], true);
      if (!target) return message.safeReply(`No user found matching ${args[1]}`);
      response = await clearWarnings(target, message.guildId);
    } else if (sub === "clearautomod") {
      const target = await message.guild.resolveMember(args[1], true);
      if (!target) return message.safeReply(`No user found matching ${args[1]}`);
      response = await clearAutomodWarnings(target, message.guildId);
    } else {
      response = `Invalid subcommand ${sub}`;
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const sub = interaction.options.getSubcommand();
    const user = interaction.options.getUser("user");
    const target = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!target) return interaction.followUp({ content: `No user found matching ${user.tag}` });

    let response = "";
    if (sub === "list") {
      response = await listWarnings(target, interaction.guildId);
    } else if (sub === "automod") {
      response = await listAutomodWarnings(target, interaction.guildId);
    } else if (sub === "clear") {
      response = await clearWarnings(target, interaction.guildId);
    } else if (sub === "clearautomod") {
      response = await clearAutomodWarnings(target, interaction.guildId);
    } else {
      response = `Invalid subcommand ${sub}`;
    }

    await interaction.followUp(response);
  },
};

async function listWarnings(target, guildId) {
  if (!target) return "No user provided";
  if (target.user.bot) return "Bots don't have warnings";

  const warnings = await getWarningLogs(guildId, target.id);
  if (!warnings.length) return `${target.user.username} has no warnings`;

  const acc = warnings
    .map((warning, i) => {
      const admin = warning.admin?.tag || warning.admin?.username || warning.admin?.id || "Unknown";
      return `${i + 1}. ${warning.reason} [By ${admin}]`;
    })
    .join("\n")
    .slice(0, 4000);

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: `${target.user.username}'s warnings` })
    .setDescription(acc);

  return { embeds: [embed] };
}

async function listAutomodWarnings(target, guildId) {
  if (!target) return "No user provided";
  if (target.user.bot) return "Bots don't have warnings";

  const logs = await getAutoModLogs(guildId, target.id);
  if (!logs.length) return `${target.user.username} has no automod warnings`;

  const memberDb = await getMember(guildId, target.id);
  const acc = logs
    .map((log, i) => {
      const reason = String(log.reason || "Automod violation").replace(/\n+/g, " · ");
      const content = log.content ? ` — "${String(log.content).slice(0, 80)}"` : "";
      const strikes = log.strikes ? ` (+${log.strikes} strike${log.strikes === 1 ? "" : "s"})` : "";
      return `${i + 1}. ${reason}${strikes}${content}`;
    })
    .join("\n")
    .slice(0, 4000);

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: `${target.user.username}'s automod warnings (${memberDb.warnings || 0} total)` })
    .setDescription(acc);

  return { embeds: [embed] };
}

async function clearWarnings(target, guildId) {
  if (!target) return "No user provided";
  if (target.user.bot) return "Bots don't have warnings";

  const memberDb = await getMember(guildId, target.id);
  memberDb.warnings = 0;
  await memberDb.save();

  await clearWarningLogs(guildId, target.id);
  await clearAutoModLogs(guildId, target.id);
  return `${target.user.username}'s warnings have been cleared`;
}

async function clearAutomodWarnings(target, guildId) {
  if (!target) return "No user provided";
  if (target.user.bot) return "Bots don't have warnings";

  await clearAutoModLogs(guildId, target.id);
  const remaining = await getWarningLogs(guildId, target.id);
  const memberDb = await getMember(guildId, target.id);
  memberDb.warnings = remaining.length;
  await memberDb.save();

  return `${target.user.username}'s automod warnings have been cleared`;
}
