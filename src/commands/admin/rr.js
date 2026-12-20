const {
  ApplicationCommandOptionType,
  ChannelType,
  EmbedBuilder,
  parseEmoji,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const {
  getPanelByMessage,
  addPanelRole,
  removePanelRole,
  deletePanel,
  listPanels,
} = require("@schemas/ReactionRoles");
const { refreshPanelMessage, ensurePanelReactions } = require("@helpers/RolePanels");
const { validateRoleForPanel } = require("@helpers/RolePanelRules");
const { buildV2Payload } = require("@helpers/Cards");
const {
  openCreateEditor,
  openManageEditor,
  buildManageSelector,
} = require("@handlers/rolePanelBuilder");

const STYLES = ["primary", "secondary", "success", "danger"];

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "rr",
  description: "manage role panels with the visual builder",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    aliases: ["rolepanel"],
    usage: "<create|manage|toggle|add|remove|list|delete|help>",
    minArgsCount: 1,
    subcommands: [
      { trigger: "create", description: "open the visual role-panel builder (slash command)" },
      { trigger: "manage", description: "edit an existing role panel (slash command)" },
      { trigger: "toggle", description: "enable or disable role panels for this server" },
      { trigger: "add <messageId> <role> [label] [emoji] [style]", description: "add a role to a panel" },
      { trigger: "remove <messageId> <role>", description: "remove a role from a panel" },
      { trigger: "list", description: "list all role panels" },
      { trigger: "delete <messageId>", description: "delete a role panel" },
      { trigger: "help", description: "show role panel help" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "create",
        description: "open the visual role-panel builder",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "channel where the panel will be posted",
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
            required: false,
          },
        ],
      },
      {
        name: "manage",
        description: "edit an existing role panel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "message_id",
            description: "the panel message id (omit to pick from a list)",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
        ],
      },
      { name: "toggle", description: "enable or disable role panels for this server", type: ApplicationCommandOptionType.Subcommand },
      {
        name: "add",
        description: "add a role to a panel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "message_id",
            description: "the panel message id",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
          {
            name: "role",
            description: "the role to give",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
          {
            name: "label",
            description: "button/option label (defaults to role name)",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
          {
            name: "emoji",
            description: "emoji for reaction/button/option",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
          {
            name: "style",
            description: "button style (BUTTON mode)",
            type: ApplicationCommandOptionType.String,
            required: false,
            choices: STYLES.map((style) => ({ name: style, value: style })),
          },
        ],
      },
      {
        name: "remove",
        description: "remove a role from a panel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "message_id",
            description: "the panel message id",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
          {
            name: "role",
            description: "the role to remove",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      { name: "list", description: "list all role panels", type: ApplicationCommandOptionType.Subcommand },
      {
        name: "delete",
        description: "delete a role panel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "message_id",
            description: "the panel message id",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      { name: "help", description: "show role panel help", type: ApplicationCommandOptionType.Subcommand },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "help").toLowerCase();
    const settings = data.settings;
    let response;

    if (sub === "toggle") {
      response = await toggleFeature(settings);
    } else if (sub === "create" || sub === "manage") {
      response = "Use `/rr create` or `/rr manage` to open the visual role-panel builder — prefix commands cannot host the interactive editor.";
    } else if (sub === "add") {
      const panel = await getPanelByMessage(args[1]);
      const role = message.guild.findMatchingRoles(args[2] || "")[0];
      const label = args[3];
      const emoji = args[4];
      const style = args[5];
      response = await addRoleToPanel(message.guild, panel, role, label, emoji, style, message.client);
    } else if (sub === "remove") {
      const panel = await getPanelByMessage(args[1]);
      const role = message.guild.findMatchingRoles(args[2] || "")[0];
      response = await removeRoleFromPanel(panel, role, message.client);
    } else if (sub === "list") {
      response = await listRolePanels(message.guild);
    } else if (sub === "delete") {
      response = await deleteRolePanel(message.client, args[1]);
    } else if (sub === "help") {
      response = helpMessage();
    } else {
      response = "Invalid subcommand. Use `rr <create|manage|toggle|add|remove|list|delete|help>`";
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;
    let response;

    if (sub === "toggle") {
      response = await toggleFeature(settings);
    } else if (sub === "create") {
      const channel = interaction.options.getChannel("channel");
      return openCreateEditor(interaction, channel);
    } else if (sub === "manage") {
      const messageId = interaction.options.getString("message_id");
      if (messageId) {
        const panel = await getPanelByMessage(messageId);
        if (!panel || panel.guild_id !== interaction.guild.id) {
          return interaction.followUp("No role panel found with that message ID.");
        }
        return openManageEditor(interaction, panel);
      }
      const panels = await listPanels(interaction.guild.id);
      if (panels.length === 0) {
        return interaction.followUp("No role panels configured yet. Use `/rr create` to build one.");
      }
      const card = buildManageSelector(panels, interaction.guild);
      return interaction.editReply(buildV2Payload([card]));
    } else if (sub === "add") {
      const panel = await getPanelByMessage(interaction.options.getString("message_id"));
      const role = interaction.options.getRole("role");
      response = await addRoleToPanel(
        interaction.guild,
        panel,
        role,
        interaction.options.getString("label"),
        interaction.options.getString("emoji"),
        interaction.options.getString("style"),
        interaction.client
      );
    } else if (sub === "remove") {
      const panel = await getPanelByMessage(interaction.options.getString("message_id"));
      const role = interaction.options.getRole("role");
      response = await removeRoleFromPanel(panel, role, interaction.client);
    } else if (sub === "list") {
      response = await listRolePanels(interaction.guild);
    } else if (sub === "delete") {
      response = await deleteRolePanel(interaction.client, interaction.options.getString("message_id"));
    } else if (sub === "help") {
      response = helpMessage();
    } else {
      response = "Invalid subcommand";
    }

    await interaction.followUp(response);
  },
};

async function toggleFeature(settings) {
  const enabled = !settings.reaction_roles?.enabled;
  settings.set("reaction_roles.enabled", enabled);
  await settings.save();
  return enabled
    ? "`SYSTEM 128 // ROLE PANELS ENABLED` — members can now use role panels."
    : "`SYSTEM 128 // ROLE PANELS DISABLED` — panels are paused until you enable them again.";
}

function parseEmoteInput(input, guild) {
  if (!input || !String(input).trim()) return { emote: "" };
  const raw = String(input).trim();
  if (/^\d{15,21}$/.test(raw)) {
    if (!guild.emojis.cache.has(raw)) return { error: "That custom emoji does not belong to this server." };
    return { emote: raw };
  }
  const parsed = parseEmoji(raw);
  if (!parsed) return { error: "Invalid emoji." };
  if (parsed.id) {
    if (!guild.emojis.cache.has(parsed.id)) return { error: "That custom emoji does not belong to this server." };
    return { emote: parsed.id };
  }
  if (!parsed.name) return { error: "Invalid emoji." };
  return { emote: parsed.name };
}

async function addRoleToPanel(guild, panel, role, label, emojiInput, style, client) {
  if (!panel || panel.guild_id !== guild.id) return "No role panel found with that message ID.";
  const error = validateRoleForPanel(guild, role);
  if (error) return error;

  const mode = panel.mode || "SELECT";
  const roleLimit = mode === "REACTION" ? 20 : 25;
  if ((panel.roles || []).length >= roleLimit) {
    return `${mode} panels can contain at most ${roleLimit} roles.`;
  }
  const parsed = parseEmoteInput(emojiInput, guild);
  if (parsed.error) return parsed.error;
  if (mode === "REACTION" && !parsed.emote) {
    return "Reaction panels need an emoji. Example: `rr add <messageId> <role> <label> 🎉`";
  }

  let styleNorm;
  if (style) {
    styleNorm = String(style).toLowerCase();
    if (!STYLES.includes(styleNorm)) return `Invalid button style. Use one of: ${STYLES.join(", ")}`;
  }

  const entry = {
    emote: parsed.emote || "",
    role_id: role.id,
    label: String(label || role.name).slice(0, 80),
    style: styleNorm,
  };

  const updated = await addPanelRole(panel.message_id, entry);
  if (!updated) return "Failed to update the panel data.";

  await refreshPanelMessage(client, updated);
  if (mode === "REACTION") {
    const channel =
      guild.channels.cache.get(updated.channel_id) || (await guild.channels.fetch(updated.channel_id).catch(() => null));
    const message = channel?.isTextBased?.() ? await channel.messages.fetch(updated.message_id).catch(() => null) : null;
    if (message) await ensurePanelReactions(message, updated, guild);
  }
  return `\`SYSTEM 128 // ROLE ADDED\` — ${role.toString()} is now on the panel.`;
}

async function removeRoleFromPanel(panel, role, client) {
  if (!panel) return "No role panel found with that message ID.";
  if (!role) return "Select a valid role.";
  const before = (panel.roles || []).length;
  const updated = await removePanelRole(panel.message_id, { roleId: role.id });
  if (!updated || (updated.roles || []).length === before) return `${role.toString()} is not on that panel.`;
  await refreshPanelMessage(client, updated);
  return `\`SYSTEM 128 // ROLE REMOVED\` — ${role.toString()} was removed from the panel.`;
}

async function listRolePanels(guild) {
  const panels = await listPanels(guild.id);
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: "SYSTEM 128 // ROLE PANELS", iconURL: guild.iconURL() ?? undefined })
    .setFooter({ text: "Use /rr help for usage" });

  if (panels.length === 0) {
    embed.setDescription("No role panels configured. Create one with `/rr create`.");
    return { embeds: [embed] };
  }

  const lines = panels.slice(0, 20).map((panel) => {
    const channel = guild.channels.cache.get(panel.channel_id);
    const channelText = channel ? channel.toString() : `<#${panel.channel_id}>`;
    return `• \`${panel.message_id}\` ${channelText} — **${panel.mode}** / **${panel.behavior}** · ${(panel.roles || []).length} role(s)`;
  });
  embed.setDescription(lines.join("\n").slice(0, 4096));
  return { embeds: [embed] };
}

async function deleteRolePanel(client, messageId) {
  if (!messageId) return "Provide a panel message ID.";
  const panel = await getPanelByMessage(messageId);
  if (!panel) return "No role panel found with that message ID.";

  const guild = client.guilds.cache.get(panel.guild_id);
  if (guild) {
    const channel =
      guild.channels.cache.get(panel.channel_id) || (await guild.channels.fetch(panel.channel_id).catch(() => null));
    if (channel?.isTextBased()) {
      const message = await channel.messages.fetch(panel.message_id).catch(() => null);
      if (message) await message.delete().catch(() => {});
    }
  }

  await deletePanel(panel.message_id);
  return `\`SYSTEM 128 // PANEL DELETED\` — \`${panel.message_id}\` is gone.`;
}

function helpMessage() {
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(EMBED_COLORS.BOT_EMBED)
        .setAuthor({ name: "SYSTEM 128 // ROLE PANEL HELP" })
        .setDescription(
          "**Recommended visual builder**\n" +
            "`/rr create` — open the live role-panel builder (layout, behaviour, roles, look, post)\n" +
            "`/rr manage` — pick an existing panel and edit it\n\n" +
            "**Layouts**\n" +
            "`SELECT` — dropdown role selector (recommended, max 1 for unique panels)\n" +
            "`BUTTON` — clickable role buttons\n" +
            "`REACTION` — classic emoji reactions (unique emoji per role)\n\n" +
            "**Behaviours**\n" +
            "`TOGGLE` — pick any combination\n" +
            "`UNIQUE` — one role from the panel at a time\n" +
            "`ADD` — only grants roles\n" +
            "`REMOVE` — only removes roles\n\n" +
            "**Other commands**\n" +
            "`/rr toggle` — enable/disable role panels\n" +
            "`/rr list` — list panels\n" +
            "`/rr delete <messageId>` — delete a panel\n" +
            "`/rr help` — this help\n\n" +
            "Legacy CLI compatibility: `rr add <messageId> <role> [label] [emoji] [style]` and `rr remove <messageId> <role>` still work."
        )
        .setFooter({ text: "SYSTEM 128 // Chilling Domain" }),
    ],
  };
}
