const { EmbedBuilder, ApplicationCommandOptionType, AttachmentBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config.js");
const fetch = require("node-fetch");

const QUOTE_API_URL = "https://quote.yuri.ly/generate";
const QUOTE_TIMEOUT = 15000;

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "quote",
  description: "quote a message as an image",
  category: "FUN",
  botPermissions: ["EmbedLinks", "AttachFiles"],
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
    const target = await resolveTarget(message, args[0]);
    if (!target) {
      return message.safeReply("`SYSTEM 128 // QUOTE FAULT`\n> Reply to a message or provide a valid message ID/link.");
    }

    const quote = await buildQuote(target, message.author);
    await message.safeReply(quote);
  },

  async interactionRun(interaction) {
    const target = await resolveMessage(interaction.guild, interaction.channel, interaction.options.getString("message"));
    if (!target) {
      return interaction.followUp("`SYSTEM 128 // QUOTE FAULT`\n> Provide a valid message ID or link.");
    }

    const quote = await buildQuote(target, interaction.user);
    await interaction.followUp(quote);
  },
};

/**
 * Resolve the target message from a reply or the first argument
 * @param {import('discord.js').Message} message
 * @param {string} [input]
 */
async function resolveTarget(message, input) {
  if (message.reference?.messageId) {
    const replied = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    if (replied) return replied;
  }
  if (input) return resolveMessage(message.guild, message.channel, input);
  return null;
}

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
 * Generate a quote image, falling back to an embed if the API is unavailable
 * @param {import('discord.js').Message} target
 * @param {import('discord.js').User} author
 */
async function buildQuote(target, author) {
  const attachment = await generateQuoteImage(target);
  if (attachment) return { files: [attachment] };
  return buildQuoteEmbed(target, author);
}

/**
 * @param {import('discord.js').Message} target
 */
async function generateQuoteImage(target) {
  const content = target.content || target.embeds?.[0]?.description || "*No text content*";
  const payload = {
    type: "quote",
    format: "png",
    backgroundColor: "#1b1429",
    width: 512,
    height: 768,
    scale: 2,
    messages: [
      {
        from: {
          id: 1,
          name: target.member?.displayName || target.author.globalName || target.author.username,
          photo: { url: target.author.displayAvatarURL({ extension: "png", size: 256 }) },
        },
        text: content.replace(/<a?:(\w+):\d+>/g, ":$1:").slice(0, 4000),
        entities: [],
        avatar: true,
      },
    ],
  };

  try {
    const response = await fetch(QUOTE_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      timeout: QUOTE_TIMEOUT,
    });
    if (!response.ok) return null;

    const data = await response.json();
    const base64 = data?.result?.image || data?.image;
    if (!base64 || typeof base64 !== "string") return null;

    const buffer = Buffer.from(base64.replace(/^data:image\/\w+;base64,/, ""), "base64");
    if (buffer.length < 100) return null;
    return new AttachmentBuilder(buffer, { name: "quote.png" });
  } catch (ex) {
    return null;
  }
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
