const { EmbedBuilder, ApplicationCommandOptionType } = require("discord.js");
const { EMBED_COLORS } = require("@root/config.js");
const { translate } = require("@helpers/HttpUtils");
const { GOOGLE_TRANSLATE } = require("@src/data.json");

// Discord limits to a maximum of 25 choices for slash command
// Add any 25 language codes from here: https://cloud.google.com/translate/docs/languages

const choices = [
  "ar",
  "cs",
  "de",
  "en",
  "es",
  "fa",
  "fr",
  "hi",
  "hr",
  "it",
  "ja",
  "ko",
  "la",
  "nl",
  "pl",
  "pt",
  "ru",
  "ta",
  "te",
  "th",
  "tr",
  "uk",
  "vi",
  "zh-CN",
];

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "translate",
  description: "translate a message or reply to a message",
  cooldown: 10,
  category: "UTILITY",
  botPermissions: ["EmbedLinks"],
  command: {
    enabled: true,
    aliases: ["tr"],
    usage: "[iso-code] [message]",
    minArgsCount: 0,
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "language",
        description: "translation language",
        type: ApplicationCommandOptionType.String,
        required: true,
        choices: choices.map((choice) => ({ name: GOOGLE_TRANSLATE[choice], value: choice })),
      },
      {
        name: "text",
        description: "the text that requires translation",
        type: ApplicationCommandOptionType.String,
        required: true,
      },
    ],
  },

  async messageRun(message, args) {
    const input = await resolveInput(message, args);
    if (typeof input === "string") return message.safeReply(input);

    const response = await getTranslation(message.author, input.text, input.outputCode);
    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const outputCode = interaction.options.getString("language");
    const input = interaction.options.getString("text");
    const response = await getTranslation(interaction.user, input, outputCode);
    await interaction.followUp(response);
  },
};

/**
 * Resolve the target language and text from arguments or a replied message
 * @param {import('discord.js').Message} message
 * @param {string[]} args
 */
async function resolveInput(message, args) {
  let outputCode = (args[0] || "").toLowerCase();
  let text = args.slice(1).join(" ").trim();
  let replied;

  if (message.reference?.messageId) {
    replied = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    if (replied && !text) {
      text = replied.content || replied.embeds?.[0]?.description || "";
    }
  }

  if (!outputCode) {
    if (replied) outputCode = "en";
    else return "Provide a language code, for example: `translate es Hello world` or reply to a message.";
  }

  const code = Object.keys(GOOGLE_TRANSLATE).find((key) => key.toLowerCase() === outputCode);
  if (!code || outputCode === "auto") {
    return "Invalid translation code. Visit [here](https://cloud.google.com/translate/docs/languages) to see supported codes.";
  }
  outputCode = code;

  if (!text) {
    if (replied) return "The replied message has no readable text to translate.";
    return "Provide some valid translation text, or reply to a message.";
  }

  return { outputCode, text };
}

async function getTranslation(author, input, outputCode) {
  const data = await translate(input, outputCode);
  if (!data) return "Failed to translate your text. All translation providers are unavailable.";

  const embed = new EmbedBuilder()
    .setAuthor({
      name: `${author.username} says`,
      iconURL: author.avatarURL(),
    })
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setDescription(data.output.slice(0, 4000))
    .setFooter({
      text: `${data.inputLang} (${data.inputCode}) ⟶ ${data.outputLang} (${data.outputCode}) • ${data.provider}`,
    });

  return { embeds: [embed] };
}
