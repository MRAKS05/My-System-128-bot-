const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");
const { splitCommaList } = require("@helpers/AutomodParsing");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "badwords",
  description: "manage the automod bad word list",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 1,
    usage: "<add|remove|list> [word, word]",
    subcommands: [
      { trigger: "add <word>, <word>", description: "add one or more filtered words (comma-separated)" },
      { trigger: "remove <word>, <word>", description: "remove one or more filtered words (comma-separated)" },
      { trigger: "list", description: "list filtered words" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "add",
        description: "add filtered words (comma-separated)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "word",
            description: "word(s) or phrase(s) to filter, separated by commas",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "remove",
        description: "remove filtered words (comma-separated)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "word",
            description: "word(s) or phrase(s) to remove, separated by commas",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "list",
        description: "list filtered words",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = args[0].toLowerCase();
    const value = args.slice(1).join(" ").trim();
    const response = await run(sub, value, data.settings);
    await syncNativeAutomod(message.guild, data.settings).catch(() => {});
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const value = interaction.options.getString("word");
    const response = await run(sub, value, data.settings);
    await syncNativeAutomod(interaction.guild, data.settings).catch(() => {});
    await interaction.followUp(response);
  },
};

async function run(sub, value, settings) {
  const stored = Array.isArray(settings.automod.badwords) ? settings.automod.badwords : [];
  const words = [...new Set(splitCommaList(stored).map((word) => word.toLowerCase()))];
  // Always attach the working array to the document, otherwise add/remove push
  // into a detached copy and settings.save() persists nothing.
  settings.automod.badwords = words;
  if (words.join("\n") !== stored.join("\n")) {
    await settings.save();
  }

  if (sub === "list") {
    if (!words.length) return "No filtered words configured.";
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setAuthor({ name: `Automod · Filtered Words (${words.length})` })
      .setDescription(words.map((word) => `\`${word}\``).join(", ").slice(0, 4000));
    return { embeds: [embed] };
  }

  if (sub !== "add" && sub !== "remove") return "Invalid subcommand. Use `add`, `remove` or `list`.";

  const entries = splitCommaList(value)
    .map((word) => word.toLowerCase())
    .filter((word) => word.length <= 100);

  if (!entries.length) {
    return "Provide one or more words (100 characters or fewer each), separated by commas.";
  }

  if (sub === "add") {
    const added = [];
    const already = [];
    for (const word of entries) {
      if (words.includes(word)) already.push(word);
      else {
        words.push(word);
        added.push(word);
      }
    }
    if (!added.length) return `${already.map((word) => `\`${word}\``).join(", ")} already filtered.`;
    settings.automod.badwords = words;
    await settings.save();
    const lines = [`\`SYSTEM 128 // FILTER UPDATED\` — blocked: ${added.map((w) => `\`${w}\``).join(", ")}`];
    if (already.length) lines.push(`Already filtered: ${already.map((w) => `\`${w}\``).join(", ")}`);
    return lines.join("\n");
  }

  const removed = [];
  const missing = [];
  for (const word of entries) {
    const index = words.indexOf(word);
    if (index < 0) missing.push(word);
    else {
      words.splice(index, 1);
      removed.push(word);
    }
  }
  if (!removed.length) return `${missing.map((word) => `\`${word}\``).join(", ")} not filtered.`;
  settings.automod.badwords = words;
  await settings.save();
  const lines = [`\`SYSTEM 128 // FILTER UPDATED\` — unblocked: ${removed.map((w) => `\`${w}\``).join(", ")}`];
  if (missing.length) lines.push(`Not filtered: ${missing.map((w) => `\`${w}\``).join(", ")}`);
  return lines.join("\n");
}
