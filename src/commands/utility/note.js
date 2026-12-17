const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { STATUS_VARIABLES, formatVariableHelp, resolveTemplate, buildClientContext } = require("@helpers/Placeholders");
const { getPresenceConfig, savePresenceConfig, resetPresenceConfig } = require("@schemas/BotConfig");
const { refresh } = require("@handlers/presence");

const NOTE_TYPES = ["CUSTOM", "PLAYING", "WATCHING", "LISTENING", "COMPETING"];
const NOTE_STATUSES = ["online", "idle", "dnd", "invisible"];

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "note",
  description: "change the note shown on the bot's profile (custom status)",
  category: "UTILITY",
  validations: [
    {
      callback: (ctx) => (ctx.client?.config?.OWNER_IDS || []).includes(ctx.user?.id || ctx.author?.id),
      message: "`SYSTEM 128 // ACCESS DENIED` — only the bot owner can change the bot's profile note.",
    },
  ],
  command: {
    enabled: true,
    usage: "<set|add|remove|list|type|status|reset|help>",
    minArgsCount: 1,
    subcommands: [
      { trigger: "set <text>", description: "replace the profile note with live variables" },
      { trigger: "add <text>", description: "add another note to the rotation" },
      { trigger: "remove <index>", description: "remove a note from the rotation" },
      { trigger: "list", description: "show the current profile note settings" },
      { trigger: "type <type>", description: "set activity type (CUSTOM, PLAYING, WATCHING, LISTENING, COMPETING)" },
      { trigger: "status <status>", description: "set online status (online, idle, dnd, invisible)" },
      { trigger: "reset", description: "restore the config.js presence" },
      { trigger: "help", description: "list real-time variables you can use" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "set",
        description: "replace the profile note",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "text",
            description: "note text (supports variables, see /note help)",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "add",
        description: "add another note to the rotation",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "text",
            description: "note text (supports variables, see /note help)",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "remove",
        description: "remove a note from the rotation",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "index",
            description: "note number from the list",
            type: ApplicationCommandOptionType.Integer,
            required: true,
          },
        ],
      },
      { name: "list", description: "show the current profile note settings", type: ApplicationCommandOptionType.Subcommand },
      {
        name: "type",
        description: "set the activity type",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "type",
            description: "activity type",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: NOTE_TYPES.map((t) => ({ name: t, value: t })),
          },
        ],
      },
      {
        name: "status",
        description: "set the bot online status",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "status",
            description: "online status",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: NOTE_STATUSES.map((s) => ({ name: s, value: s })),
          },
        ],
      },
      { name: "reset", description: "restore the config.js presence", type: ApplicationCommandOptionType.Subcommand },
      { name: "help", description: "list real-time variables you can use", type: ApplicationCommandOptionType.Subcommand },
    ],
  },

  async messageRun(message, args) {
    const sub = (args[0] || "help").toLowerCase();
    let response;

    if (sub === "set") {
      response = await setNote(message.client, args.slice(1).join(" ").trim(), message.author.id);
    } else if (sub === "add") {
      response = await addNote(message.client, args.slice(1).join(" ").trim(), message.author.id);
    } else if (sub === "remove") {
      response = await removeNote(message.client, Number.parseInt(args[1], 10));
    } else if (sub === "list") {
      response = await listNotes(message.client);
    } else if (sub === "type") {
      response = await setType(message.client, (args[1] || "").toUpperCase());
    } else if (sub === "status") {
      response = await setStatus(message.client, (args[1] || "").toLowerCase());
    } else if (sub === "reset") {
      response = await resetNote(message.client);
    } else if (sub === "help") {
      response = helpEmbed();
    } else {
      response = "Invalid subcommand. Use `note <set|add|remove|list|type|status|reset|help>`";
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const sub = interaction.options.getSubcommand();
    let response;

    if (sub === "set") {
      response = await setNote(interaction.client, interaction.options.getString("text"), interaction.user.id);
    } else if (sub === "add") {
      response = await addNote(interaction.client, interaction.options.getString("text"), interaction.user.id);
    } else if (sub === "remove") {
      response = await removeNote(interaction.client, interaction.options.getInteger("index"));
    } else if (sub === "list") {
      response = await listNotes(interaction.client);
    } else if (sub === "type") {
      response = await setType(interaction.client, interaction.options.getString("type"));
    } else if (sub === "status") {
      response = await setStatus(interaction.client, interaction.options.getString("status"));
    } else if (sub === "reset") {
      response = await resetNote(interaction.client);
    } else if (sub === "help") {
      response = helpEmbed();
    } else {
      response = "Invalid subcommand";
    }

    await interaction.followUp(response);
  },
};

async function getBase(client) {
  const current = await getPresenceConfig({ fresh: true });
  return {
    status: current?.status || client.config.PRESENCE.STATUS,
    type: current?.type || client.config.PRESENCE.TYPE,
    messages: Array.isArray(current?.messages) ? [...current.messages] : [],
  };
}

async function applyRefresh(client) {
  try {
    await refresh(client);
  } catch {
    // presence will refresh on the next tick
  }
}

async function setNote(client, text, userId) {
  if (!text) return "Provide the note text. Use `note help` to see variables.";
  if (text.length > 128) return "The note is too long (max 128 characters).";
  const base = await getBase(client);
  await savePresenceConfig({ status: base.status, type: base.type, messages: [text], updated_by: userId });
  await applyRefresh(client);
  const preview = resolveTemplate(text, buildClientContext(client));
  return `\`SYSTEM 128 // NOTE UPDATED\` — profile note set:\n> ${preview.slice(0, 128)}`;
}

async function addNote(client, text, userId) {
  if (!text) return "Provide note text to add.";
  if (text.length > 128) return "Each note must be 128 characters or fewer.";
  const base = await getBase(client);
  if (base.messages.length >= 10) return "You can store at most 10 rotating notes.";
  base.messages.push(text);
  await savePresenceConfig({ status: base.status, type: base.type, messages: base.messages, updated_by: userId });
  await applyRefresh(client);
  return `\`SYSTEM 128 // NOTE ADDED\` — ${base.messages.length} note(s) now rotate on the bot's profile.`;
}

async function removeNote(client, index) {
  const base = await getBase(client);
  if (!Number.isInteger(index) || index < 1 || index > base.messages.length) {
    return `Provide a valid note number (1–${base.messages.length || 0}).`;
  }
  base.messages.splice(index - 1, 1);
  await savePresenceConfig({ status: base.status, type: base.type, messages: base.messages });
  await applyRefresh(client);
  return `\`SYSTEM 128 // NOTE REMOVED\` — note #${index} deleted. ${base.messages.length} remaining.`;
}

async function listNotes(client) {
  const base = await getBase(client);
  const current = await getPresenceConfig({ fresh: true });
  const usingOverride = Boolean(current);
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: "SYSTEM 128 // PROFILE NOTE", iconURL: client.user?.displayAvatarURL?.() })
    .addFields(
      { name: "Source", value: usingOverride ? "Custom (saved in database)" : "Default (config.js)", inline: true },
      { name: "Status", value: base.status, inline: true },
      { name: "Type", value: base.type, inline: true }
    )
    .setFooter({ text: "Use note help to see live variables" });

  if (base.messages.length === 0) {
    const fallback = Array.isArray(client.config.PRESENCE.MESSAGE)
      ? client.config.PRESENCE.MESSAGE
      : [client.config.PRESENCE.MESSAGE];
    embed.setDescription(
      "No custom notes set — using config default:\n" +
        fallback.map((m) => `• ${resolveTemplate(String(m), buildClientContext(client))}`).join("\n")
    );
  } else {
    const lines = base.messages.map((msg, i) => {
      const preview = resolveTemplate(msg, buildClientContext(client));
      return `**${i + 1}.** \`${msg.slice(0, 80)}\`\n→ ${preview.slice(0, 128)}`;
    });
    embed.setDescription(lines.join("\n").slice(0, 4096));
  }
  return { embeds: [embed] };
}

async function setType(client, type) {
  if (!NOTE_TYPES.includes(type)) return `Invalid type. Use one of: ${NOTE_TYPES.join(", ")}`;
  const base = await getBase(client);
  await savePresenceConfig({ status: base.status, type, messages: base.messages });
  await applyRefresh(client);
  return `\`SYSTEM 128 // NOTE TYPE SET\` — activity type is now **${type}**.`;
}

async function setStatus(client, status) {
  if (!NOTE_STATUSES.includes(status)) return `Invalid status. Use one of: ${NOTE_STATUSES.join(", ")}`;
  const base = await getBase(client);
  await savePresenceConfig({ status, type: base.type, messages: base.messages });
  await applyRefresh(client);
  return `\`SYSTEM 128 // STATUS SET\` — bot status is now **${status}**.`;
}

async function resetNote(client) {
  await resetPresenceConfig();
  await applyRefresh(client);
  return "`SYSTEM 128 // NOTE RESET` — restored the default presence from config.js.";
}

function helpEmbed() {
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(EMBED_COLORS.BOT_EMBED)
        .setAuthor({ name: "SYSTEM 128 // PROFILE NOTE VARIABLES" })
        .setDescription(
          "Discord does not allow bots to edit their About Me, so this command controls the profile-visible custom status/activity.\n" +
            "Variables are filled live every 60 seconds.\n```\n" +
            formatVariableHelp(STATUS_VARIABLES) +
            "\n```\n\n" +
            "**Commands**\n" +
            "`note set <text>` — replace the note\n" +
            "`note add <text>` — add to the rotation (up to 10)\n" +
            "`note remove <index>` — remove a note\n" +
            "`note list` — show current settings and preview\n" +
            "`note type <CUSTOM|PLAYING|WATCHING|LISTENING|COMPETING>`\n" +
            "`note status <online|idle|dnd|invisible>`\n" +
            "`note reset` — restore config.js presence\n\n" +
            "Example: `note set {members} members • {servers} server • {uptime}`"
        )
        .setFooter({ text: "SYSTEM 128 // Chilling Domain • owner only" }),
    ],
  };
}
