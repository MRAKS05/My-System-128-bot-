const { EmbedBuilder, ApplicationCommandOptionType } = require("discord.js");
const { MESSAGES, EMBED_COLORS } = require("@root/config.js");
const { getJson } = require("@helpers/HttpUtils");

const animals = ["cat", "dog", "panda", "fox", "red_panda", "koala", "bird", "kangaroo"];
const animalRoutes = { red_panda: "redpanda" };
const BASE_URL = "https://api.animality.xyz";

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "animal",
  description: "shows a random animal image",
  cooldown: 5,
  category: "FUN",
  botPermissions: ["EmbedLinks"],
  command: {
    enabled: true,
    usage: "<type>",
    minArgsCount: 1,
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "name",
        description: "animal type",
        type: ApplicationCommandOptionType.String,
        required: true,
        choices: animals.map((animal) => ({ name: animal, value: animal })),
      },
    ],
  },

  async messageRun(message, args) {
    const choice = (args[0] || "").toLowerCase();
    if (!animals.includes(choice)) {
      return message.safeReply(`Invalid animal selected. Available animals:\n${animals.join(", ")}`);
    }
    const response = await getAnimal(message.author, choice);
    return message.safeReply(response);
  },

  async interactionRun(interaction) {
    const choice = interaction.options.getString("name");
    const response = await getAnimal(interaction.user, choice);
    await interaction.followUp(response);
  },
};

async function getAnimal(user, choice) {
  const route = animalRoutes[choice] || choice;
  const response = await getJson(`${BASE_URL}/img/${route}`);
  const imageUrl = response.success ? response.data?.image : null;
  if (!imageUrl) return MESSAGES.API_ERROR;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.TRANSPARENT)
    .setImage(imageUrl)
    .setFooter({ text: `Requested by ${user.tag}` });

  return { embeds: [embed] };
}
