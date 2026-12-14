const { EmbedBuilder, ApplicationCommandOptionType } = require("discord.js");
const { EMBED_COLORS } = require("@root/config.js");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "quote",
  description: "quote a message as an embed",
  category: "FUN",
  botPermissions: ["EmbedLinks"],
  command: {
    enabled: true,
    aliases: ["quotemsg", "quoter"],
    usage: "[message ID or link]",
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "message",
        description: "message ID or link to quote",
        type: ApplicationCommandOptionType.String,
        required: true,
      },
    ],
  },

  async messageRun(message, args) {
    let target;
    if (message.reference?.messageId) {
      target = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    } else if (args[0]) {
      target = await resolveMessage(message.guild, message.channel, args[0]);
    }

    if (!target) {
      return message.safeReply("`SYSTEM 128 // QUOTE FAULT`\n> Reply to a message or provide a valid message ID/link.");
    }

    const response = buildQuoteEmbed(target, message.author);
    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const input = interaction.options.getString("message");
    const target = await resolveMessage(interaction.guild, interaction.channel, input);

    if (!target) {
      return interaction.followUp("`SYSTEM 128 // QUOTE FAULT`\n> Provide a valid message ID or link.");
    }

    const response = buildQuoteEmbed(target, interaction.user);
    await interaction.followUp(response);
  },
};

/**
 * Resolve a message from an ID or a Discord message link
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').GuildBasedChannel} channel
 * @param {string} input
 */
async function resolveMessage(guild, channel, input) {
  if (!input || typeof input !== "string") return null;

  const ids = input.match(/\d{17,20}/g) || [];
  const messageId = ids.length ? ids[ids.length - 1] : input;
  const channelId = ids.length >= 2 ? ids[ids.length - 2] : channel.id;

  const resolved = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!resolved || !resolved.isTextBased()) return null;

  return resolved.messages.fetch(messageId).catch(() => null);
}

/**
 * @param {import('discord.js').Message} target
 * @param {import('discord.js').User} author
 */
function buildQuoteEmbed(target, author) {
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: target.author.tag, iconURL: target.author.displayAvatarURL() })
    .setDescription(target.content || "*No text content*")
    .setFooter({ text: `SYSTEM 128 // quoted by ${author.tag}` })
    .setTimestamp(target.createdAt);

  const image = target.attachments.find((att) => att.contentType?.startsWith("image/"));
  if (image) embed.setImage(image.url);

  const extra = target.attachments.filter((att) => att !== image);
  if (extra.size) {
    embed.addFields({
      name: "Attachments",
      value: extra.map((att) => `[${att.name}](${att.url})`).join("\n"),
    });
  }

  embed.addFields({ name: "Source", value: `[Jump to message](${target.url})` });
  return { embeds: [embed] };
}
