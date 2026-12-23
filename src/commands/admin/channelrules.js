const { ApplicationCommandOptionType, ChannelType, MessageFlags } = require("discord.js");
const { isRuleChannel, COPY } = require("@helpers/ChannelRules");
const { buildChannelRulesPayload } = require("@helpers/ChannelRulesPanel");

function resolveTargetChannel(guild, channel) {
  if (!channel || !isRuleChannel(channel)) return null;
  return channel;
}

function findTargetChannelByArg(message, query) {
  if (!query) return message.channel;
  const match = message.guild.findMatchingChannels(query);
  if (!match.length) return null;
  return match[0];
}

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "channelrules",
  description: "configure media-only, no-links and sticky protocols for a channel",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    aliases: ["crules"],
    usage: "[channel]",
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "channel",
        description: "the text or announcement channel to configure (default: current channel)",
        type: ApplicationCommandOptionType.Channel,
        required: false,
        channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
      },
    ],
  },

  async messageRun(message, args, data) {
    const query = args[0];
    const channel = query ? findTargetChannelByArg(message, query) : message.channel;
    if (!channel) {
      return message.safeReply(COPY.errors.channelNotFound(query));
    }
    if (!resolveTargetChannel(message.guild, channel)) {
      return message.safeReply(COPY.errors.unsupportedChannel);
    }

    const payload = buildChannelRulesPayload(message.guild, data.settings, channel.id);
    if (!payload) return message.safeReply(COPY.errors.unsupportedChannel);
    await message.safeReply(payload);
  },

  async interactionRun(interaction, data) {
    const channel = interaction.options.getChannel("channel") || interaction.channel;
    if (!resolveTargetChannel(interaction.guild, channel)) {
      return interaction.followUp({ content: COPY.errors.unsupportedChannel, flags: MessageFlags.Ephemeral });
    }

    const payload = buildChannelRulesPayload(interaction.guild, data.settings, channel.id);
    if (!payload) {
      return interaction.followUp({ content: COPY.errors.unsupportedChannel, flags: MessageFlags.Ephemeral });
    }
    await interaction.editReply(payload);
  },
};
