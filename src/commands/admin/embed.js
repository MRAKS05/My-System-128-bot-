const { ApplicationCommandOptionType, ChannelType } = require("discord.js");
const { openEditor, openEmbedEditorById } = require("@handlers/embedBuilder");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "embed",
  description: "open the visual embed builder",
  category: "ADMIN",
  userPermissions: ["ManageMessages"],
  command: {
    enabled: true,
    usage: "",
    minArgsCount: 0,
    aliases: ["say"],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "channel",
        description: "default channel to send the embed to",
        type: ApplicationCommandOptionType.Channel,
        channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
        required: false,
      },
      {
        name: "edit",
        description: "message ID of an existing /embed post to edit",
        type: ApplicationCommandOptionType.String,
        required: false,
      },
    ],
  },

  async messageRun(message) {
    return message.safeReply(
      "Use `/embed` to build an embed or `/embededit` to edit one — prefix commands cannot host the interactive editor."
    );
  },

  async interactionRun(interaction) {
    const editId = interaction.options.getString("edit");
    if (editId) return openEmbedEditorById(interaction, editId.trim());
    const channel = interaction.options.getChannel("channel");
    return openEditor(interaction, channel);
  },
};
