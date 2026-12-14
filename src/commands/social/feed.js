const genReaction = require("./shared/reaction");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "feed",
  description: "feed someone with an anime gif",
  category: "SOCIAL",
  cooldown: 5,
  command: {
    enabled: true,
  },
  slashCommand: {
    enabled: true,
  },

  async messageRun(message) {
    const embed = await genReaction("feed", message.author);
    await message.safeReply({ embeds: [embed] });
  },

  async interactionRun(interaction) {
    const embed = await genReaction("feed", interaction.user);
    await interaction.followUp({ embeds: [embed] });
  },
};
