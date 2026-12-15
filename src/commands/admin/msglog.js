const { ApplicationCommandOptionType, ChannelType } = require("discord.js");

const MAX_LOG_CHANNELS = 5;

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "msglog",
  description: "configure message logging channels",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    usage: "<add|remove|list|off> [#channel]",
    minArgsCount: 1,
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "add",
        description: "start logging messages in a channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "the log channel",
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
            required: true,
          },
        ],
      },
      {
        name: "remove",
        description: "stop logging messages in a channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "the log channel to remove",
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
            required: true,
          },
        ],
      },
      {
        name: "list",
        description: "list the configured message log channels",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "off",
        description: "disable message logging",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = args[0].toLowerCase();
    let channel;

    if (sub === "add" || sub === "remove") {
      channel = message.mentions.channels.first();
      if (!channel) return message.safeReply("Mention the log channel, for example: `msglog add #logs`");
    }

    const response = await updateConfig(sub, channel, data.settings);
    return message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const channel = interaction.options.getChannel("channel");
    const response = await updateConfig(sub, channel, data.settings);
    return interaction.followUp(response);
  },
};

/**
 * @param {string} sub
 * @param {import('discord.js').GuildBasedChannel} [channel]
 * @param {object} settings
 */
async function updateConfig(sub, channel, settings) {
  const channels = Array.isArray(settings.msglog_channels) ? settings.msglog_channels : [];

  switch (sub) {
    case "add": {
      if (!channel || !channel.isTextBased()) return "Select a valid text channel";
      if (!channel.canSendEmbeds()) {
        return "I need `View Channel`, `Send Messages` and `Embed Links` in that channel";
      }
      if (channels.includes(channel.id)) return `${channel.toString()} is already a message log channel`;
      if (channels.length >= MAX_LOG_CHANNELS) {
        return `You can only log to ${MAX_LOG_CHANNELS} channels at a time. Remove one first.`;
      }

      settings.msglog_channels = [...channels, channel.id];
      await settings.save();
      return `Message logging enabled for ${channel.toString()}`;
    }

    case "remove": {
      if (!channel || !channels.includes(channel.id)) return "That channel is not a message log channel";
      settings.msglog_channels = channels.filter((id) => id !== channel.id);
      await settings.save();
      return `Message logging disabled for ${channel.toString()}`;
    }

    case "list": {
      if (channels.length === 0) return "Message logging is disabled. Use `msglog add #channel` to enable it.";
      const list = channels.map((id) => `<#${id}>`).join("\n");
      return `**Message log channels (${channels.length}/${MAX_LOG_CHANNELS}):**\n${list}`;
    }

    case "off": {
      if (channels.length === 0) return "Message logging is already disabled";
      settings.msglog_channels = [];
      await settings.save();
      return "Message logging disabled for all channels";
    }

    default:
      return "Incorrect usage. Use `msglog <add|remove|list|off> [#channel]`";
  }
}
