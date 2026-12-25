const { ApplicationCommandOptionType } = require("discord.js");
const { openEditPicker, openEmbedEditorById } = require("@handlers/embedBuilder");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "embededit",
  description: "edit embeds created by /embed",
  category: "ADMIN",
  userPermissions: ["ManageMessages"],
  command: {
    enabled: true,
    usage: "[message_id]",
    minArgsCount: 0,
    aliases: ["embedmanager"],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "message_id",
        description: "message ID of a /embed post (omit to pick from a list)",
        type: ApplicationCommandOptionType.String,
        required: false,
      },
    ],
  },

  async messageRun(message) {
    return message.safeReply(
      "Use `/embededit` or `/embed edit:<message_id>` to edit embeds created by `/embed`."
    );
  },

  async interactionRun(interaction) {
    const messageId = interaction.options.getString("message_id");
    if (messageId) return openEmbedEditorById(interaction, messageId.trim());
    return openEditPicker(interaction);
  },
};
