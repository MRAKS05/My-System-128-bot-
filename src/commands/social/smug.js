const genReaction = require("./shared/reaction");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "smug",
  description: "show off a smug anime gif",
  category: "SOCIAL",
  cooldown: 5,
  command: {
    enabled: true,
  },
  slashCommand: {
    enabled: true,
  },

  async messageRun(message) {
    const embed = await genReaction("smug", message.author);
    await message.safeReply({ embeds: [embed] });
  },

  async interactionRun(interaction) {
    const embed = await genReaction("smug", interaction.user);
    await interaction.followUp({ embeds: [embed] });
  },
};
