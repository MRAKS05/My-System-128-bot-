const { AttachmentBuilder, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { buildSource, renderSource } = require("./renderer");
const { archiveQuote } = require("./archive");
const { quoteHandler } = require("@src/handlers");

/**
 * Render and send a quote, registering the live settings session
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').Message} target
 * @param {import('discord.js').User} author
 * @param {object} prefs
 * @param {function(object): Promise<import('discord.js').Message>} send
 */
async function sendQuote(client, target, author, prefs, send) {
  try {
    const source = buildSource(target);
    const buffer = await renderSource(source, prefs);
    const attachment = new AttachmentBuilder(buffer, { name: "quote.png" });

    const sent = await send({ files: [attachment], components: quoteHandler.buildComponents() });
    if (sent) {
      const archive = await archiveQuote(target, author, { buffer, skipChannelId: sent.channelId });
      await quoteHandler.register(client, sent, {
        prefs,
        owner: author,
        source,
        archive: archive ? { channelId: archive.channelId, messageId: archive.id } : null,
      });
    }
    return sent;
  } catch (ex) {
    client.logger?.error("quoteRender", ex);
    const fallback = buildQuoteEmbed(target, author);
    const sent = await send(fallback);
    if (sent) {
      await archiveQuote(target, author, { embed: fallback.embeds[0], skipChannelId: sent.channelId });
    }
    return sent;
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

module.exports = {
  sendQuote,
  buildQuoteEmbed,
};
