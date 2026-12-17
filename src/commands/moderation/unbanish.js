const { unbanishTarget } = require("@helpers/ModUtils");
const { getModResponseEmbed } = require("@helpers/ModResponses");
const { ApplicationCommandOptionType } = require("discord.js");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "unbanish",
  description: "removes the banish role from a member",
  category: "MODERATION",
  botPermissions: ["ManageRoles"],
  userPermissions: ["ManageRoles"],
  command: {
    enabled: true,
    usage: "<ID|@member> [reason]",
    minArgsCount: 1,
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
        name: "reason",
        description: "reason for lifting the banishment",
        type: ApplicationCommandOptionType.String,
        required: false,
      },
    ],
  },

  async messageRun(message, args) {
    const target = await message.guild.resolveMember(args[0], true);
    if (!target) return message.safeReply(`No member found matching ${args[0]}`);
    const reason = message.content.split(args[0])[1]?.trim() || "";
    const response = await unbanish(message.member, target, reason);
    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const user = interaction.options.getUser("user");
    const reason = interaction.options.getString("reason") || "";
    const target = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!target) return interaction.followUp(`No member found matching ${user.username}`);

    const response = await unbanish(interaction.member, target, reason);
    await interaction.followUp(response);
  },
};

async function unbanish(issuer, target, reason) {
  const response = await unbanishTarget(issuer, target, reason);
  if (typeof response === "boolean")
    return getModResponseEmbed("unbanish", { target: target.user.username, moderator: issuer.user.tag, reason });
  if (response === "NO_BANISH_ROLE")
    return "`SYSTEM 128 // UNBANISH FAULT` — no banish role configured. Run `setup banish <role>` first.";
  if (response === "NOT_BANISHED") return `${target.user.username} does not have the banish role.`;
  if (response === "BOT_PERM") return `I do not have permission to unbanish ${target.user.username}`;
  if (response === "MEMBER_PERM") return `You do not have permission to unbanish ${target.user.username}`;
  if (response === "NOT_MEMBER") return `${target.user.username} is not in this server`;
  return `Failed to unbanish ${target.user.username}`;
}
