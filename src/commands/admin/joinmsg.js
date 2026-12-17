const { ApplicationCommandOptionType, ChannelType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { JOIN_VARIABLES, formatVariableHelp } = require("@helpers/Placeholders");
const { sendWelcomePreview } = require("@handlers/welcome");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "joinmsg",
  description: "configure the custom join message",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    aliases: ["welcome"],
    usage: "<toggle|channel|add|remove|list|embed|test|help>",
    minArgsCount: 1,
    subcommands: [
      { trigger: "toggle", description: "enable or disable join messages" },
      { trigger: "channel <#channel>", description: "set the channel where join messages are posted" },
      { trigger: "add <message>", description: "add a join message template to the list" },
      { trigger: "remove <index>", description: "remove a message template by its number" },
      { trigger: "list", description: "list all join message templates" },
      { trigger: "embed <on|off>", description: "send join messages as embeds or plain text" },
      { trigger: "test", description: "send a preview of the join message" },
      { trigger: "help", description: "list available join message variables" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      { name: "toggle", description: "enable or disable join messages", type: ApplicationCommandOptionType.Subcommand },
      {
        name: "channel",
        description: "set the channel where join messages are posted",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "target channel",
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
            required: true,
          },
        ],
      },
      {
        name: "add",
        description: "add a join message template",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "message",
            description: "template text (supports variables, see help)",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "remove",
        description: "remove a join message template",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "index",
            description: "template number from the list",
            type: ApplicationCommandOptionType.Integer,
            required: true,
          },
        ],
      },
      { name: "list", description: "list all join message templates", type: ApplicationCommandOptionType.Subcommand },
      {
        name: "embed",
        description: "send join messages as embeds or plain text",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "enabled",
            description: "enable or disable embed style",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: [
              { name: "on", value: "on" },
              { name: "off", value: "off" },
            ],
          },
        ],
      },
      { name: "test", description: "send a preview of the join message", type: ApplicationCommandOptionType.Subcommand },
      { name: "help", description: "list available join message variables", type: ApplicationCommandOptionType.Subcommand },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "help").toLowerCase();
    const settings = data.settings;
    let response;

    if (sub === "toggle") {
      response = await toggleWelcome(settings);
    } else if (sub === "channel") {
      const channel = message.guild.findMatchingChannels(args[1] || "")[0];
      response = await setWelcomeChannel(message.guild, settings, channel);
    } else if (sub === "add") {
      const template = args.slice(1).join(" ").trim();
      response = await addWelcomeMessage(settings, template);
    } else if (sub === "remove") {
      response = await removeWelcomeMessage(settings, Number.parseInt(args[1], 10));
    } else if (sub === "list") {
      response = listWelcomeMessages(message.guild, settings);
    } else if (sub === "embed") {
      response = await setEmbedMode(settings, (args[1] || "").toLowerCase() === "on");
    } else if (sub === "test") {
      const channel = resolveTestChannel(message.guild, settings, message.channel);
      response = await testWelcome(message.member, settings, channel);
    } else if (sub === "help") {
      response = helpEmbed();
    } else {
      response = "Invalid subcommand. Use `joinmsg <toggle|channel|add|remove|list|embed|test|help>`";
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;
    let response;

    if (sub === "toggle") {
      response = await toggleWelcome(settings);
    } else if (sub === "channel") {
      response = await setWelcomeChannel(interaction.guild, settings, interaction.options.getChannel("channel"));
    } else if (sub === "add") {
      response = await addWelcomeMessage(settings, interaction.options.getString("message"));
    } else if (sub === "remove") {
      response = await removeWelcomeMessage(settings, interaction.options.getInteger("index"));
    } else if (sub === "list") {
      response = listWelcomeMessages(interaction.guild, settings);
    } else if (sub === "embed") {
      response = await setEmbedMode(settings, interaction.options.getString("enabled") === "on");
    } else if (sub === "test") {
      const channel = resolveTestChannel(interaction.guild, settings, interaction.channel);
      response = await testWelcome(interaction.member, settings, channel);
    } else if (sub === "help") {
      response = helpEmbed();
    } else {
      response = "Invalid subcommand";
    }

    await interaction.followUp(response);
  },
};

function ensureWelcome(settings) {
  if (!settings.welcome) settings.welcome = {};
  if (!Array.isArray(settings.welcome.messages)) settings.welcome.messages = [];
  if (settings.welcome.enabled === undefined) settings.welcome.enabled = false;
  if (settings.welcome.embed === undefined) settings.welcome.embed = true;
  return settings.welcome;
}

async function toggleWelcome(settings) {
  const cfg = ensureWelcome(settings);
  if (!cfg.enabled) {
    if (!cfg.channel_id) return "Set a channel first with `joinmsg channel #channel`.";
    if (cfg.messages.length === 0) return "Add at least one message first with `joinmsg add <message>`.";
  }
  cfg.enabled = !cfg.enabled;
  await settings.save();
  return cfg.enabled
    ? "`SYSTEM 128 // JOIN MESSAGES ENABLED` — new members will be greeted."
    : "`SYSTEM 128 // JOIN MESSAGES DISABLED` — greetings are paused.";
}

async function setWelcomeChannel(guild, settings, channel) {
  if (!channel || !channel.isTextBased()) return "Mention a valid text channel.";
  const perms = channel.permissionsFor(guild.members.me);
  if (!perms.has(["SendMessages", "EmbedLinks"])) {
    return `I need \`SendMessages\` and \`EmbedLinks\` permissions in ${channel.toString()}.`;
  }
  const cfg = ensureWelcome(settings);
  cfg.channel_id = channel.id;
  await settings.save();
  return `\`SYSTEM 128 // JOIN CHANNEL SET\` — greetings will be posted in ${channel.toString()}.`;
}

async function addWelcomeMessage(settings, template) {
  const text = String(template || "").trim();
  if (!text) return "Provide a join message template.";
  if (text.length > 1500) return "That template is too long (max 1500 characters).";
  const cfg = ensureWelcome(settings);
  if (cfg.messages.length >= 25) return "You can store at most 25 join message templates.";
  cfg.messages.push(text);
  await settings.save();
  return `\`SYSTEM 128 // JOIN MESSAGE SAVED\` — template #${cfg.messages.length} added.`;
}

async function removeWelcomeMessage(settings, index) {
  const cfg = ensureWelcome(settings);
  if (!Number.isInteger(index) || index < 1 || index > cfg.messages.length) {
    return `Provide a valid template number (1–${cfg.messages.length || 0}).`;
  }
  cfg.messages.splice(index - 1, 1);
  await settings.save();
  return `\`SYSTEM 128 // JOIN MESSAGE REMOVED\` — template #${index} deleted.`;
}

function listWelcomeMessages(guild, settings) {
  const cfg = ensureWelcome(settings);
  const channel = cfg.channel_id ? guild.channels.cache.get(cfg.channel_id) : null;
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: "SYSTEM 128 // JOIN MESSAGES", iconURL: guild.iconURL() ?? undefined })
    .addFields(
      { name: "Status", value: cfg.enabled ? "Enabled" : "Disabled (default)", inline: true },
      { name: "Channel", value: channel ? channel.toString() : "Not set", inline: true },
      { name: "Style", value: cfg.embed === false ? "Plain text" : "Embed", inline: true }
    )
    .setFooter({ text: "Use joinmsg help to see available variables" });

  if (cfg.messages.length === 0) {
    embed.addFields({ name: "Templates", value: "No templates yet. Add one with `joinmsg add <message>`." });
    return { embeds: [embed] };
  }

  const lines = cfg.messages.map((msg, i) => `**${i + 1}.** ${msg.replace(/\n+/g, " ").slice(0, 140)}`);
  embed.addFields({ name: `Templates (${cfg.messages.length})`, value: lines.join("\n").slice(0, 1024) });
  return { embeds: [embed] };
}

async function setEmbedMode(settings, enabled) {
  const cfg = ensureWelcome(settings);
  cfg.embed = Boolean(enabled);
  await settings.save();
  return `\`SYSTEM 128 // JOIN STYLE UPDATED\` — messages will be sent as **${cfg.embed ? "embeds" : "plain text"}**.`;
}

function resolveTestChannel(guild, settings, fallback) {
  const cfg = ensureWelcome(settings);
  const configured = cfg.channel_id
    ? guild.channels.cache.get(cfg.channel_id) || null
    : null;
  return configured && configured.isTextBased() ? configured : fallback;
}

async function testWelcome(member, settings, channel) {
  const cfg = ensureWelcome(settings);
  if (!channel || !channel.isTextBased()) return "No valid channel available for the preview.";
  const template = cfg.messages.length > 0 ? cfg.messages[Math.floor(Math.random() * cfg.messages.length)] : "Welcome {mention} to **{server}**! You are member #{memberCount}.";
  try {
    await sendWelcomePreview(member, template, channel, cfg.embed !== false);
  } catch {
    return "Failed to send the preview. Check my permissions in that channel.";
  }
  return "`SYSTEM 128 // PREVIEW SENT` — check the channel above.";
}

function helpEmbed() {
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(EMBED_COLORS.BOT_EMBED)
        .setAuthor({ name: "SYSTEM 128 // JOIN MESSAGE VARIABLES" })
        .setDescription(
          "Use these variables inside any join message template:\n```\n" +
            formatVariableHelp(JOIN_VARIABLES) +
            "\n```\n\n" +
            "**Commands**\n" +
            "`joinmsg toggle` — enable/disable join messages (off by default)\n" +
            "`joinmsg channel <#channel>` — set target channel\n" +
            "`joinmsg add <message>` — add a template (one is picked at random)\n" +
            "`joinmsg remove <index>` — remove a template\n" +
            "`joinmsg list` — show settings and templates\n" +
            "`joinmsg embed <on|off>` — embed or plain text style\n" +
            "`joinmsg test` — preview the message"
        )
        .setFooter({ text: "SYSTEM 128 // Chilling Domain" }),
    ],
  };
}
