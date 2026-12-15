const { ApplicationCommandOptionType } = require("discord.js");
const { punish } = require("@helpers/ModUtils");
const { getModResponseEmbed } = require("@helpers/ModResponses");
const { parseDuration, formatDuration } = require("@helpers/duration");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "tempban",
  description: "bans a user for a limited time",
  category: "MODERATION",
  botPermissions: ["BanMembers"],
  userPermissions: ["BanMembers"],
  command: {
    enabled: true,
    aliases: ["tb"],
    usage: "<ID|@member> <duration> [reason]",
    minArgsCount: 2,
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "user",
        description: "the target user",
        type: ApplicationCommandOptionType.User,
        required: true,
      },
      {
        name: "duration",
        description: "ban duration (e.g. 1h, 7d)",
        type: ApplicationCommandOptionType.String,
        required: true,
      },
      {
        name: "reason",
        description: "reason for the temporary ban",
        type: ApplicationCommandOptionType.String,
        required: false,
      },
    ],
  },

  async messageRun(message, args) {
    const match = await message.client.resolveUsers(args[0], true);
    const target = match[0];
    if (!target) return message.safeReply(`No user found matching ${args[0]}`);

    const ms = parseDuration(args[1]);
    if (!ms) return message.safeReply("Provide a valid duration. Examples: `1h`, `7d`, `1h30m`.");

    const reason = args.slice(2).join(" ").trim();
    const response = await tempban(message.guild, message.member, target, ms, reason);
    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const target = interaction.options.getUser("user");
    const ms = parseDuration(interaction.options.getString("duration"));
    if (!ms) return interaction.followUp("Provide a valid duration. Examples: `1h`, `7d`, `1h30m`.");

    const reason = interaction.options.getString("reason");
    const response = await tempban(interaction.guild, interaction.member, target, ms, reason);
    await interaction.followUp(response);
  },
};

/**
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').GuildMember} moderator
 * @param {import('discord.js').User} target
 * @param {number} duration
 * @param {string} reason
 */
async function tempban(guild, moderator, target, duration, reason) {
  const result = await punish(guild, target, "TEMPBAN", { duration, reason, moderator });
  if (result === "MEMBER_PERM") return `You do not have permission to ban ${target.username}`;
  if (result === "BOT_PERM") return `I do not have permission to ban ${target.username}`;
  if (!result || typeof result === "string") return `Failed to temporarily ban ${target.username}`;

  return getModResponseEmbed("tempban", {
    target: target.username,
    moderator: moderator?.user?.tag || moderator?.tag,
    reason,
    extras: [{ name: "DURATION", value: formatDuration(duration) }],
  });
}
