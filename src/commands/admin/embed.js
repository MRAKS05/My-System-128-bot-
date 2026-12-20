const { ApplicationCommandOptionType, ChannelType } = require("discord.js");
const { openEditor } = require("@handlers/embedBuilder");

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
    ],
  },

  async messageRun(message) {
    return message.safeReply(
      "Use `/embed` to open the visual embed builder — prefix commands cannot host the interactive editor."
    );
  },

  async interactionRun(interaction) {
    const channel = interaction.options.getChannel("channel");
    return openEditor(interaction, channel);
  },
};
