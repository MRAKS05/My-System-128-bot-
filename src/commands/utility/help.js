const { CommandCategory, BotClient } = require("@src/structures");
const { EMBED_COLORS, PREFIX_COMMANDS } = require("@root/config.js");
const {
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  Message,
  ButtonBuilder,
  CommandInteraction,
  ApplicationCommandOptionType,
  ButtonStyle,
} = require("discord.js");
const { getCommandUsage, getSlashUsage } = require("@handlers/command");

const CMDS_PER_PAGE = 6;
const IDLE_TIMEOUT = 30;

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "help",
  description: "command help menu",
  category: "UTILITY",
  botPermissions: ["EmbedLinks"],
  command: {
    enabled: true,
    usage: "[command]",
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "command",
        description: "name of the command",
        required: false,
        type: ApplicationCommandOptionType.String,
      },
    ],
  },

  async messageRun(message, args, data) {
    const trigger = args[0];
    const prefix = data.prefix || PREFIX_COMMANDS.DEFAULT_PREFIX;

    // !help
    if (!trigger) {
      const response = await getHelpMenu(message, prefix);
      const sentMsg = await message.safeReply(response);
      return waiter(sentMsg, message.author.id, prefix);
    }

    // check if command help (!help ban)
    const cmd = message.client.getCommand(trigger);
    if (cmd) {
      const embed = cmd.command?.enabled ? getCommandUsage(cmd, prefix, trigger) : getSlashUsage(cmd);
      return message.safeReply({ embeds: [embed] });
    }

    // slash-only command
    const slashCmd = message.client.slashCommands.get(trigger.toLowerCase());
    if (slashCmd) {
      return message.safeReply({ embeds: [getSlashUsage(slashCmd)] });
    }

    // No matching command found
    await message.safeReply("No matching command found");
  },

  async interactionRun(interaction) {
    const cmdName = interaction.options.getString("command");
    const prefix = PREFIX_COMMANDS.DEFAULT_PREFIX;

    // /help
    if (!cmdName) {
      const response = await getHelpMenu(interaction, prefix);
      const sentMsg = await interaction.followUp(response);
      return waiter(sentMsg, interaction.user.id, prefix);
    }

    // slash command help
    const slashCmd = interaction.client.slashCommands.get(cmdName.toLowerCase());
    if (slashCmd) {
      return interaction.followUp({ embeds: [getSlashUsage(slashCmd)] });
    }

    // prefix-only command help
    const cmd = interaction.client.getCommand(cmdName.toLowerCase());
    if (cmd) {
      return interaction.followUp({ embeds: [getCommandUsage(cmd, prefix, cmdName)] });
    }

    // No matching command found
    await interaction.followUp("No matching command found");
  },
};

/**
 * Collect every loaded command (prefix + slash) grouped by category
 * @param {BotClient} client
 * @returns {Map<string, Map<string, object>>}
 */
function collectCommands(client) {
  const map = new Map();

  const add = (cmd) => {
    if (!cmd?.category) return;
    if (!map.has(cmd.category)) map.set(cmd.category, new Map());
    map.get(cmd.category).set(cmd.name, cmd);
  };

  client.commands.forEach(add);
  client.slashCommands.forEach(add);

  return map;
}

/**
 * Returns the categories that actually have commands, in display order
 * @param {BotClient} client
 */
function getAvailableCategories(client) {
  const map = collectCommands(client);

  return Object.keys(CommandCategory)
    .filter((key) => map.has(key) && CommandCategory[key].enabled !== false && !CommandCategory[key].hidden)
    .map((key) => ({
      key,
      ...CommandCategory[key],
      commands: Array.from(map.get(key).values()),
    }));
}

/**
 * @param {CommandInteraction | Message} source
 * @param {string} prefix
 */
async function getHelpMenu({ client, guild }, prefix) {
  const categories = getAvailableCategories(client);
  const totalCommands = categories.reduce((sum, cat) => sum + cat.commands.length, 0);

  const options = categories.map((cat) => ({
    label: `${cat.name} (${cat.commands.length})`,
    description: `View ${cat.name} commands`,
    value: cat.key,
    emoji: cat.emoji,
  }));

  const menuRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("help-menu")
      .setPlaceholder("Choose the command category")
      .addOptions(options)
  );

  // Buttons Row
  let components = [];
  components.push(
    new ButtonBuilder().setCustomId("previousBtn").setEmoji("⬅️").setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId("nextBtn").setEmoji("➡️").setStyle(ButtonStyle.Secondary).setDisabled(true)
  );

  let buttonsRow = new ActionRowBuilder().addComponents(components);

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setThumbnail(client.user.displayAvatarURL())
    .setDescription(
      "**About Me:**\n" +
        `Hello I am ${guild.members.me?.displayName || client.user.username}!\n` +
        "Chilling Domain's exclusive multipurpose discord bot\n\n" +
        `**Prefix:** \`${prefix}\`\n` +
        "**Slash Commands:** `/`\n" +
        `**Commands:** ${totalCommands} in ${categories.length} categories\n\n` +
        "Select a category from the menu below to see every command inside it."
    );

  return {
    embeds: [embed],
    components: [menuRow, buttonsRow],
  };
}

/**
 * @param {Message} msg
 * @param {string} userId
 * @param {string} prefix
 */
const waiter = (msg, userId, prefix) => {
  const collector = msg.channel.createMessageComponentCollector({
    filter: (reactor) => reactor.user.id === userId && msg.id === reactor.message.id,
    idle: IDLE_TIMEOUT * 1000,
    dispose: true,
    time: 5 * 60 * 1000,
  });

  let arrEmbeds = [];
  let currentPage = 0;
  let menuRow = msg.components[0];
  let buttonsRow = msg.components[1];

  collector.on("collect", async (response) => {
    if (!["help-menu", "previousBtn", "nextBtn"].includes(response.customId)) return;
    await response.deferUpdate();

    switch (response.customId) {
      case "help-menu": {
        const cat = response.values[0].toUpperCase();
        arrEmbeds = getCategoryEmbeds(msg.client, cat, prefix);
        currentPage = 0;

        // Buttons Row
        let components = [];
        buttonsRow.components.forEach((button) =>
          components.push(ButtonBuilder.from(button).setDisabled(arrEmbeds.length > 1 ? false : true))
        );

        buttonsRow = new ActionRowBuilder().addComponents(components);
        msg.editable && (await msg.edit({ embeds: [arrEmbeds[currentPage]], components: [menuRow, buttonsRow] }));
        break;
      }

      case "previousBtn":
        if (currentPage !== 0) {
          --currentPage;
          msg.editable && (await msg.edit({ embeds: [arrEmbeds[currentPage]], components: [menuRow, buttonsRow] }));
        }
        break;

      case "nextBtn":
        if (currentPage < arrEmbeds.length - 1) {
          currentPage++;
          msg.editable && (await msg.edit({ embeds: [arrEmbeds[currentPage]], components: [menuRow, buttonsRow] }));
        }
        break;
    }
  });

  collector.on("end", () => {
    if (!msg.guild || !msg.channel) return;
    return msg.editable && msg.edit({ components: [] });
  });
};

/**
 * Returns an array of embeds listing every command in a category
 * @param {BotClient} client
 * @param {string} category
 * @param {string} prefix
 */
function getCategoryEmbeds(client, category, prefix) {
  const map = collectCommands(client);
  const commands = Array.from((map.get(category) || new Map()).values()).sort((a, b) => a.name.localeCompare(b.name));
  const meta = CommandCategory[category] || { name: category };

  if (commands.length === 0) {
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setThumbnail(meta.image)
      .setAuthor({ name: `${meta.name} Commands` })
      .setDescription("No commands in this category");

    return [embed];
  }

  const prefixNames = new Set(client.commands.map((cmd) => cmd.name));
  const slashNames = new Set(client.slashCommands.keys());

  const pages = [];
  while (commands.length) {
    pages.push(commands.splice(0, CMDS_PER_PAGE));
  }

  const arrEmbeds = [];
  for (const [index, page] of pages.entries()) {
    const lines = page.map((cmd) => {
      const invokes = [];
      if (prefixNames.has(cmd.name)) invokes.push(`\`${prefix}${cmd.name}\``);
      if (slashNames.has(cmd.name)) invokes.push(`\`/${cmd.name}\``);

      let block = `${invokes.join(" • ")}\n ❯ ${cmd.description}`;

      if (prefixNames.has(cmd.name) && cmd.command?.aliases?.length) {
        block += `\n ❯ **Aliases:** ${cmd.command.aliases.map((alias) => `\`${alias}\``).join(", ")}`;
      }

      return block;
    });

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setThumbnail(meta.image)
      .setAuthor({ name: `${meta.emoji ? `${meta.emoji} ` : ""}${meta.name} Commands` })
      .setDescription(lines.join("\n\n"))
      .setFooter({
        text: `page ${index + 1} of ${pages.length} | ${prefix}help <command> for more command information`,
      });

    arrEmbeds.push(embed);
  }

  return arrEmbeds;
}
