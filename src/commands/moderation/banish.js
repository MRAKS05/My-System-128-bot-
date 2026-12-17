const { banishTarget } = require("@helpers/ModUtils");
const { getModResponseEmbed } = require("@helpers/ModResponses");
const { ApplicationCommandOptionType } = require("discord.js");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "banish",
  description: "strips all roles from a member and assigns the banish role",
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
        description: "reason for the banishment",
        type: ApplicationCommandOptionType.String,
        required: false,
      },
    ],
  },

  async messageRun(message, args) {
    const target = await message.guild.resolveMember(args[0], true);
    if (!target) return message.safeReply(`No member found matching ${args[0]}`);
    const reason = message.content.split(args[0])[1]?.trim() || "";
    const response = await banish(message.member, target, reason);
    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const user = interaction.options.getUser("user");
    const reason = interaction.options.getString("reason") || "";
    const target = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!target) return interaction.followUp(`No member found matching ${user.username}`);

    const response = await banish(interaction.member, target, reason);
    await interaction.followUp(response);
  },
};

async function banish(issuer, target, reason) {
  const response = await banishTarget(issuer, target, reason);
  if (typeof response === "boolean")
    return getModResponseEmbed("banish", { target: target.user.username, moderator: issuer.user.tag, reason });
  if (response === "NO_BANISH_ROLE")
    return "`SYSTEM 128 // BANISH FAULT` — no banish role configured. Run `setup banish <role>` first.";
  if (response === "INVALID_BANISH_ROLE")
    return "`SYSTEM 128 // BANISH FAULT` — the configured banish role is managed or invalid. Re-run `setup banish <role>`.";
  if (response === "BOT_PERM") return `I do not have permission to banish ${target.user.username}`;
  if (response === "MEMBER_PERM") return `You do not have permission to banish ${target.user.username}`;
  if (response === "NOT_MEMBER") return `${target.user.username} is not in this server`;
  return `Failed to banish ${target.user.username}`;
}
