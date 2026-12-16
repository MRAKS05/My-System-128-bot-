const { ApplicationCommandOptionType, ChannelType } = require("discord.js");
const { ARCHIVE_CHANNEL_TYPES } = require("@helpers/quote/archive");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "quoteschannel",
  description: "set the channel where every quote is saved",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    aliases: ["quotechannel", "quotes"],
    usage: "<#channel|off>",
    minArgsCount: 1,
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "channel",
        description: "text channel for saved quotes (omit to disable)",
        type: ApplicationCommandOptionType.Channel,
        required: false,
        channelTypes: ARCHIVE_CHANNEL_TYPES,
      },
    ],
  },

  async messageRun(message, args, data) {
    const input = (args[0] || "").toLowerCase();
    let targetChannel = null;

    if (!["off", "none", "disable", "disabled"].includes(input)) {
      targetChannel = message.mentions.channels.first() || resolveChannel(message.guild, args[0]);
      if (!targetChannel) return message.safeReply("Provide a valid text channel or `off`.");
    }

    const response = await setQuotesChannel(targetChannel, data.settings, message.guild);
    return message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const targetChannel = interaction.options.getChannel("channel") || null;
    const response = await setQuotesChannel(targetChannel, data.settings, interaction.guild);
    return interaction.followUp(response);
  },
};

/**
 * @param {import("discord.js").Guild} guild
 * @param {string} query
 */
function resolveChannel(guild, query) {
  const value = String(query || "");
  const byId = guild.channels.cache.get(value);
  if (byId && ARCHIVE_CHANNEL_TYPES.includes(byId.type)) return byId;
  return guild.findMatchingChannels(value, ARCHIVE_CHANNEL_TYPES)[0] || null;
}

/**
 * @param {import("discord.js").GuildBasedChannel | null} targetChannel
 * @param {object} settings
 * @param {import("discord.js").Guild} guild
 */
async function setQuotesChannel(targetChannel, settings, guild) {
  if (!targetChannel && !settings.quotes_channel_id) {
    return "Quotes archive is already disabled.";
  }

  if (targetChannel) {
    if (!ARCHIVE_CHANNEL_TYPES.includes(targetChannel.type)) {
      return "Choose a normal text or announcement channel for saved quotes.";
    }
    const perms = targetChannel.permissionsFor(guild.members.me);
    if (
      !perms?.has(["ViewChannel", "SendMessages", "EmbedLinks", "AttachFiles"])
    ) {
      return `I need \`View Channel\`, \`Send Messages\`, \`Embed Links\` and \`Attach Files\` permissions in ${targetChannel}.`;
    }
  }

  settings.quotes_channel_id = targetChannel ? targetChannel.id : null;
  await settings.save();

  return targetChannel
    ? `Quotes will now be saved in ${targetChannel}.`
    : "Quotes archive disabled.";
}
