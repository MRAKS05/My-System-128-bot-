const { ApplicationCommandOptionType } = require("discord.js");
const genReaction = require("./shared/reaction");
const { getModResponse } = require("@helpers/ModResponses");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "highfive",
  description: "high five someone with an anime gif",
  category: "SOCIAL",
  cooldown: 5,
  command: {
    enabled: true,
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "user",
        description: "the target user",
        type: ApplicationCommandOptionType.User,
        required: false,
      },
    ],
  },

  async messageRun(message, args) {
    const target = await resolveTarget(message, args[0]);
    const embed = await genReaction("highfive", message.author, getModResponse("highfive", target.username));
    await message.safeReply({ embeds: [embed] });
  },

  async interactionRun(interaction) {
    const target = interaction.options.getUser("user") || interaction.user;
    const embed = await genReaction("highfive", interaction.user, getModResponse("highfive", target.username));
    await interaction.followUp({ embeds: [embed] });
  },
};

/**
 * @param {import('discord.js').Message} message
 * @param {string} [query]
 */
async function resolveTarget(message, query) {
  if (!query) return message.author;
  const [found] = await message.client.resolveUsers(query, false);
  return found || message.author;
}
