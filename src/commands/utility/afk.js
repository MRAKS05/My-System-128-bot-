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
    const response = await afkResponse(message.author, reason, message.guild.id);
    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const reason = interaction.options.getString("reason")?.trim() || "AFK";
    const response = await afkResponse(interaction.user, reason, interaction.guildId);
    await interaction.followUp(response);
  },
};

async function afkResponse(user, reason, guildId) {
  const afk = await setAfk(guildId, user.id, reason);
  return [
    "`SYSTEM 128 // AFK PROTOCOL`",
    `> OPERATOR: **${user.username}**`,
    "> STATUS: **AWAY**",
    `> REASON: ${afk.reason}`,
    "> RETURN: automatic on next transmission",
  ].join("\n");
}
