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
  name: "facts",
  description: "shows a random animal facts",
  cooldown: 5,
  category: "FUN",
  botPermissions: ["EmbedLinks"],
  command: {
    enabled: true,
    usage: "<animal>",
    aliases: ["fact"],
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
    const response = await getFact(message.author, choice);
    return message.safeReply(response);
  },

  async interactionRun(interaction) {
    const choice = interaction.options.getString("name");
    const response = await getFact(interaction.user, choice);
    await interaction.followUp(response);
  },
};

async function getFact(user, choice) {
  const route = animalRoutes[choice] || choice;
  const [factResponse, imageResponse] = await Promise.all([
    getJson(`${BASE_URL}/fact/${route}`),
    getJson(`${BASE_URL}/img/${route}`),
  ]);

  const fact = factResponse.success ? factResponse.data?.fact : null;
  if (!fact) return MESSAGES.API_ERROR;

  const imageUrl = imageResponse.success ? imageResponse.data?.image : null;
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.TRANSPARENT)
    .setDescription(fact)
    .setFooter({ text: `Requested by ${user.tag}` });

  if (imageUrl) embed.setThumbnail(imageUrl);
  return { embeds: [embed] };
}
