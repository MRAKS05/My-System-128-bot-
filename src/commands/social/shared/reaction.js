const { EmbedBuilder } = require("discord.js");
const { getJson } = require("@helpers/HttpUtils");
const { EMBED_COLORS } = require("@root/config");

/**
 * Fetch a reaction image and build the embed
 * @param {string} category
 * @param {import('discord.js').User} user
 * @param {string} [description]
 */
module.exports = async (category, user, description) => {
  try {
    const response = await getJson(`https://nekos.best/api/v2/${category}`);
    const imageUrl = response.success ? response.data?.results?.[0]?.url : null;
    if (!imageUrl) throw new Error("API error");

    const embed = new EmbedBuilder()
      .setImage(imageUrl)
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setFooter({ text: `SYSTEM 128 // REACTION · requested by ${user.tag}` });

    if (description) embed.setDescription(description);
    return embed;
  } catch (ex) {
    return new EmbedBuilder()
      .setColor(EMBED_COLORS.ERROR)
      .setDescription("Failed to fetch reaction. Try again.")
      .setFooter({ text: `SYSTEM 128 // REACTION · requested by ${user.tag}` });
  }
};
