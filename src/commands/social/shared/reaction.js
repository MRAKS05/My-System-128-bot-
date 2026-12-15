const { EmbedBuilder } = require("discord.js");
const { getJson } = require("@helpers/HttpUtils");
const { EMBED_COLORS } = require("@root/config");

/**
 * Fetch a reaction image and build the embed
 * @param {string} category
 * @param {import('discord.js').User} user
 */
module.exports = async (category, user) => {
  try {
    const response = await getJson(`https://nekos.best/api/v2/${category}`);
    const imageUrl = response.success ? response.data?.results?.[0]?.url : null;
    if (!imageUrl) throw new Error("API error");

    return new EmbedBuilder()
      .setImage(imageUrl)
      .setColor("Random")
      .setFooter({ text: `Requested By ${user.tag}` });
  } catch (ex) {
    return new EmbedBuilder()
      .setColor(EMBED_COLORS.ERROR)
      .setDescription("Failed to fetch reaction. Try again!")
      .setFooter({ text: `Requested By ${user.tag}` });
  }
};
