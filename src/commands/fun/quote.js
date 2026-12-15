const { ApplicationCommandOptionType } = require("discord.js");
const { PRESETS } = require("@helpers/quote/options");
const { resolvePrefs } = require("@helpers/quote/prefs");
const { sendQuote } = require("@helpers/quote/publish");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "quote",
  description: "quote a message as an image",
  category: "FUN",
  botPermissions: ["EmbedLinks", "AttachFiles", "AddReactions"],
  command: {
    enabled: true,
    aliases: ["quotemsg", "quoter"],
    usage: "[message ID/link] [marks:on|off] [bold:on|off] [italic:on|off] [font:serif|sans] [avatar:faded|color|grayscale] [ratio:wide|square] [preset:classic|paper|terminal]",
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
      {
        name: "preset",
        description: "styling preset",
        type: ApplicationCommandOptionType.String,
        required: false,
        choices: Object.keys(PRESETS).map((name) => ({ name, value: name })),
      },
      {
        name: "settings",
        description: "free-form overrides, e.g. marks:off bold:on font:sans",
        type: ApplicationCommandOptionType.String,
        required: false,
      },
    ],
  },

  async messageRun(message, args) {
    const tokens = [...args];
    let targetArg = null;
    if (tokens[0] && !tokens[0].includes(":")) targetArg = tokens.shift();

    const target = await resolveTarget(message, targetArg);
    if (!target) {
      return message.safeReply("`SYSTEM 128 // QUOTE FAULT`\n> Reply to a message or provide a valid message ID/link.");
    }

    const prefs = await resolvePrefs(message.author, null, tokens.join(" "));
    await sendQuote(message.client, target, message.author, prefs, (payload) => message.safeReply(payload));
  },

  async interactionRun(interaction) {
    const target = await resolveMessage(
      interaction.guild,
      interaction.channel,
      interaction.options.getString("message")
    );
    if (!target) {
      return interaction.followUp("`SYSTEM 128 // QUOTE FAULT`\n> Provide a valid message ID or link.");
    }

    const preset = interaction.options.getString("preset");
    const settings = interaction.options.getString("settings");
    const prefs = await resolvePrefs(interaction.user, preset, settings);

    await sendQuote(interaction.client, target, interaction.user, prefs, (payload) => interaction.followUp(payload));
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
