const { ApplicationCommandOptionType } = require("discord.js");
const { setAfk } = require("@helpers/Afk");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "afk",
  description: "set your AFK status",
  category: "UTILITY",
  command: {
    enabled: true,
    aliases: ["away", "brb"],
    usage: "[reason]",
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "reason",
        description: "why you are away",
        type: ApplicationCommandOptionType.String,
        required: false,
      },
    ],
  },

  async messageRun(message, args) {
    const reason = args.join(" ").trim() || "AFK";
    const response = await afkResponse(message.author, reason, message.guild.id, message.member);
    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const reason = interaction.options.getString("reason")?.trim() || "AFK";
    const member =
      typeof interaction.member?.setNickname === "function"
        ? interaction.member
        : interaction.guild?.members?.cache.get(interaction.user.id);
    const response = await afkResponse(interaction.user, reason, interaction.guildId, member);
    await interaction.followUp(response);
  },
};

async function afkResponse(user, reason, guildId, member = null) {
  const afk = await setAfk(guildId, user.id, reason, member);
  return [
    "`SYSTEM 128 // AFK PROTOCOL`",
    `> OPERATOR: **${user.username}**`,
    "> STATUS: **AWAY**",
    `> REASON: ${afk.reason}`,
    "> RETURN: automatic on next transmission",
  ].join("\n");
}
