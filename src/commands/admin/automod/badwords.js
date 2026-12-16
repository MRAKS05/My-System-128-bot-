const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");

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
    usage: "<add|remove|list> [word]",
    subcommands: [
      { trigger: "add <word>", description: "add a filtered word" },
      { trigger: "remove <word>", description: "remove a filtered word" },
      { trigger: "list", description: "list filtered words" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "add",
        description: "add a filtered word",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "word",
            description: "the word or phrase to filter",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "remove",
        description: "remove a filtered word",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "word",
            description: "the word or phrase to remove",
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
  const words = settings.automod.badwords || [];

  if (sub === "list") {
    if (!words.length) return "No filtered words configured.";
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setAuthor({ name: `Automod · Filtered Words (${words.length})` })
      .setDescription(words.map((word) => `\`${word}\``).join(", ").slice(0, 4000));
    return { embeds: [embed] };
  }

  const word = (value || "").toLowerCase().trim();
  if (!word) return "Provide a word or phrase.";
  if (word.length > 100) return "Filtered words must be 100 characters or fewer.";

  if (sub === "add") {
    if (words.includes(word)) return `\`${word}\` is already filtered.`;
    settings.automod.badwords.push(word);
    await settings.save();
    return `\`SYSTEM 128 // FILTER UPDATED\` — \`${word}\` is now blocked.`;
  }

  if (sub === "remove") {
    const index = words.indexOf(word);
    if (index < 0) return `\`${word}\` is not filtered.`;
    settings.automod.badwords.splice(index, 1);
    await settings.save();
    return `\`SYSTEM 128 // FILTER UPDATED\` — \`${word}\` is no longer blocked.`;
  }

  return "Invalid subcommand. Use `add`, `remove` or `list`.";
}
