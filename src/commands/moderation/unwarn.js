const { ApplicationCommandOptionType } = require("discord.js");
const { getWarningLogs, removeWarningLog } = require("@schemas/ModLog");
const { getMember } = require("@schemas/Member");
const { getSettings } = require("@schemas/Guild");
const { getModResponseEmbed } = require("@helpers/ModResponses");
const WarnSystem = require("@helpers/WarnSystem");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "unwarn",
  description: "removes a warning from a member",
  category: "MODERATION",
  userPermissions: ["KickMembers"],
  command: {
    enabled: true,
    usage: "<ID|@member> [number]",
    minArgsCount: 1,
    aliases: ["delwarn", "rmwarn"],
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "user",
        description: "the target member",
        type: ApplicationCommandOptionType.User,
        required: true,
      },
      {
        name: "number",
        description: "warning number from warnings list (default: latest)",
        type: ApplicationCommandOptionType.Integer,
        required: false,
      },
    ],
  },

  async messageRun(message, args) {
    const target = await message.guild.resolveMember(args[0], true);
    if (!target) return message.safeReply(`No member found matching ${args[0]}`);

    const number = args[1] !== undefined ? Number.parseInt(args[1], 10) : null;
    if (args[1] !== undefined && (!Number.isInteger(number) || number < 1)) {
      return message.safeReply("Provide a valid warning number.");
    }

    const response = await unwarn(message.guild.id, target, number, message.author.tag);
    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const user = interaction.options.getUser("user");
    const target = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!target) return interaction.followUp(`No member found matching ${user.username}`);

    const number = interaction.options.getInteger("number");
    const response = await unwarn(interaction.guild.id, target, number, interaction.user.tag);
    await interaction.followUp(response);
  },
};

/**
 * @param {string} guildId
 * @param {import('discord.js').GuildMember} target
 * @param {number|null} number
 * @param {string} [moderator]
 */
async function unwarn(guildId, target, number, moderator) {
  const warnings = (await getWarningLogs(guildId, target.id)).sort(
    (a, b) => new Date(a.created_at) - new Date(b.created_at)
  );

  if (!warnings.length) return `\`SYSTEM 128 // UNWARN\` — **${target.user.username}** has no warnings.`;

  const index = (number ?? warnings.length) - 1;
  if (index < 0 || index >= warnings.length) {
    return `**${target.user.username}** only has **${warnings.length}** warning(s).`;
  }

  const warning = warnings[index];
  await removeWarningLog(guildId, target.id, warning._id);

  const settings = await getSettings(target.guild);
  const memberDb = await getMember(guildId, target.id);
  memberDb.manual_warnings = Math.max(0, Number(memberDb.manual_warnings || 0) - 1);
  WarnSystem.syncProgressMarker(memberDb, "manual", settings);
  await memberDb.save();

  return getModResponseEmbed("unwarn", {
    target: target.user.username,
    moderator,
    reason: warning.reason || "No reason provided",
    extras: [{ name: "REMAINING", value: String(memberDb.manual_warnings) }],
  });
}
