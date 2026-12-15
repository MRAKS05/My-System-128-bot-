const { ApplicationCommandType } = require("discord.js");
const { resolvePrefs } = require("@helpers/quote/prefs");
const { sendQuote } = require("@helpers/quote/publish");

/**
 * @type {import('@structures/BaseContext')}
 */
module.exports = {
  name: "quote",
  description: "quote this message as an image",
  type: ApplicationCommandType.Message,
  enabled: true,
  ephemeral: false,

  async run(interaction) {
    const target = await interaction.channel.messages.fetch(interaction.targetId).catch(() => null);
    if (!target) {
      return interaction.followUp("`SYSTEM 128 // QUOTE FAULT`\n> The message is no longer available.");
    }

    const prefs = await resolvePrefs(interaction.user);
    await sendQuote(interaction.client, target, interaction.user, prefs, (payload) => interaction.followUp(payload));
  },
};
