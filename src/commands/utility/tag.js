const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { getTag, listTags, setTag, deleteTag, useTag } = require("@schemas/Tag");
const { EMBED_COLORS } = require("@root/config");

const MAX_NAME = 32;
const MAX_CONTENT = 1900;

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "tag",
  description: "show or manage FAQ tags",
  category: "UTILITY",
  cooldown: 2,
  command: {
    enabled: true,
    aliases: ["faq"],
    usage: "[name] | list | add <name> <content> | remove <name> | info <name>",
    subcommands: [
      { trigger: "<name>", description: "show a tag" },
      { trigger: "list", description: "list all tags" },
      { trigger: "add <name> <content>", description: "create or edit a tag" },
      { trigger: "remove <name>", description: "delete a tag" },
      { trigger: "info <name>", description: "show tag details" },
    ],
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "show",
        description: "show a tag",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          { name: "name", description: "tag name", type: ApplicationCommandOptionType.String, required: true },
        ],
      },
      {
        name: "list",
        description: "list all tags",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "add",
        description: "create or edit a tag",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          { name: "name", description: "tag name", type: ApplicationCommandOptionType.String, required: true },
          { name: "content", description: "tag content", type: ApplicationCommandOptionType.String, required: true },
        ],
      },
      {
        name: "remove",
        description: "delete a tag",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          { name: "name", description: "tag name", type: ApplicationCommandOptionType.String, required: true },
        ],
      },
      {
        name: "info",
        description: "show tag details",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          { name: "name", description: "tag name", type: ApplicationCommandOptionType.String, required: true },
        ],
      },
    ],
  },

  async messageRun(message, args) {
    const sub = (args[0] || "").toLowerCase();
    let response;

    if (!sub) response = await list(message.guild.id);
    else if (sub === "list") response = await list(message.guild.id);
    else if (sub === "add") {
      if (!message.member.permissions.has("ManageMessages")) return message.safeReply("You need `Manage Messages`.");
      const name = args[1];
      const content = args.slice(2).join(" ").trim();
      response = await add(message.guild.id, message.author.id, name, content);
    } else if (sub === "remove") {
      if (!message.member.permissions.has("ManageMessages")) return message.safeReply("You need `Manage Messages`.");
      response = await remove(message.guild.id, args[1]);
    } else if (sub === "info") {
      response = await info(message.guild.id, args[1]);
    } else {
      response = await show(message.guild.id, args[0]);
    }

    if (typeof response === "string") {
      return message.reply({ content: response, allowedMentions: { parse: [] } });
    }
    await message.reply({ ...response, allowedMentions: { parse: [] } });
  },

  async interactionRun(interaction) {
    const sub = interaction.options.getSubcommand();
    const name = interaction.options.getString("name");
    let response;

    if (sub === "list") response = await list(interaction.guild.id);
    else if (sub === "add") {
      if (!interaction.member.permissions.has("ManageMessages")) {
        return interaction.followUp("You need `Manage Messages`.");
      }
      const content = interaction.options.getString("content");
      response = await add(interaction.guild.id, interaction.user.id, name, content);
    } else if (sub === "remove") {
      if (!interaction.member.permissions.has("ManageMessages")) {
        return interaction.followUp("You need `Manage Messages`.");
      }
      response = await remove(interaction.guild.id, name);
    } else if (sub === "info") response = await info(interaction.guild.id, name);
    else response = await show(interaction.guild.id, name);

    if (typeof response === "string") {
      return interaction.followUp({ content: response, allowedMentions: { parse: [] } });
    }
    await interaction.followUp({ ...response, allowedMentions: { parse: [] } });
  },
};

/**
 * @param {string} guildId
 * @param {string} query
 */
async function findTag(guildId, query) {
  if (!query) return null;
  const key = query.toLowerCase();

  const exact = await getTag(guildId, key);
  if (exact) return exact;

  const tags = await listTags(guildId);
  return (
    tags.find((tag) => tag.name.startsWith(key)) ||
    tags.find((tag) => tag.name.includes(key)) ||
    null
  );
}

async function show(guildId, query) {
  const tag = await findTag(guildId, query);
  if (!tag) return `No tag named \`${query}\`. See \`tag list\`.`;
  await useTag(guildId, tag.name);
  return tag.content;
}

async function list(guildId) {
  const tags = await listTags(guildId);
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: `SYSTEM 128 // TAG REGISTRY (${tags.length})` })
    .setDescription(tags.length ? tags.map((tag) => `\`${tag.name}\``).join(", ").slice(0, 4000) : "No tags configured.");

  return { embeds: [embed] };
}

async function add(guildId, authorId, name, content) {
  if (!name) return "Provide a tag name.";
  if (!content) return "Provide the tag content.";

  const cleanName = name.toLowerCase().slice(0, MAX_NAME);
  await setTag(guildId, cleanName, content.slice(0, MAX_CONTENT), authorId);
  return `\`SYSTEM 128 // TAG SAVED\` — \`${cleanName}\` is available.`;
}

async function remove(guildId, name) {
  if (!name) return "Provide a tag name.";
  const result = await deleteTag(guildId, name.toLowerCase());
  if (!result.deletedCount) return `No tag named \`${name}\`.`;
  return `\`SYSTEM 128 // TAG DELETED\` — \`${name.toLowerCase()}\` removed.`;
}

async function info(guildId, query) {
  const tag = await findTag(guildId, query);
  if (!tag) return `No tag named \`${query}\`.`;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: `SYSTEM 128 // TAG INFO` })
    .setDescription(`**${tag.name}**\n${tag.content.slice(0, 3500)}`)
    .addFields(
      { name: "Uses", value: String(tag.uses || 0), inline: true },
      { name: "Author", value: tag.author_id ? `<@${tag.author_id}>` : "Unknown", inline: true }
    );

  return { embeds: [embed] };
}
