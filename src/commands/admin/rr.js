const {
  ApplicationCommandOptionType,
  ChannelType,
  EmbedBuilder,
  parseEmoji,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const {
  createPanel,
  getPanelByMessage,
  addPanelRole,
  removePanelRole,
  deletePanel,
  listPanels,
} = require("@schemas/ReactionRoles");
const { refreshPanelMessage } = require("@helpers/RolePanels");

const MODES = ["REACTION", "BUTTON", "SELECT"];
const BEHAVIORS = ["TOGGLE", "UNIQUE", "ADD", "REMOVE"];
const STYLES = ["primary", "secondary", "success", "danger"];

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "rr",
  description: "manage modern role panels (reactions, buttons, select menus)",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    aliases: ["rolepanel"],
    usage: "<toggle|create|add|remove|list|delete|help>",
    minArgsCount: 1,
    subcommands: [
      { trigger: "toggle", description: "enable or disable role panels for this server" },
      { trigger: "create <#channel> <mode> <behavior> [title | description]", description: "create a role panel message" },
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
      { name: "toggle", description: "enable or disable role panels for this server", type: ApplicationCommandOptionType.Subcommand },
      {
        name: "create",
        description: "create a role panel message",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "channel where the panel will be posted",
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
            required: true,
          },
          {
            name: "mode",
            description: "how members claim roles",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: MODES.map((m) => ({ name: m, value: m })),
          },
          {
            name: "behavior",
            description: "how roles behave when selected",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: BEHAVIORS.map((b) => ({ name: b, value: b })),
          },
          {
            name: "title",
            description: "panel embed title",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
          {
            name: "description",
            description: "panel embed description",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
        ],
      },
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
            choices: STYLES.map((s) => ({ name: s, value: s })),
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
    } else if (sub === "create") {
      const channel = message.guild.findMatchingChannels(args[1] || "")[0];
      const mode = (args[2] || "").toUpperCase();
      const behavior = (args[3] || "").toUpperCase();
      const rest = args.slice(4).join(" ");
      const [title, description] = rest.includes("|") ? rest.split("|").map((s) => s.trim()) : [rest.trim(), undefined];
      response = await createRolePanel(message.guild, settings, channel, mode, behavior, title, description, message);
    } else if (sub === "add") {
      const panel = await getPanelByMessage(args[1]);
      const role = message.guild.findMatchingRoles(args[2] || "")[0];
      const label = args[3];
      const emoji = args[4];
      const style = args[5];
      response = await addRoleToPanel(message.guild, settings, panel, role, label, emoji, style, message.client);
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
      response = "Invalid subcommand. Use `rr <toggle|create|add|remove|list|delete|help>`";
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
      const mode = interaction.options.getString("mode");
      const behavior = interaction.options.getString("behavior");
      const title = interaction.options.getString("title");
      const description = interaction.options.getString("description");
      response = await createRolePanel(interaction.guild, settings, channel, mode, behavior, title, description, interaction);
    } else if (sub === "add") {
      const panel = await getPanelByMessage(interaction.options.getString("message_id"));
      const role = interaction.options.getRole("role");
      response = await addRoleToPanel(
        interaction.guild,
        settings,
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
  const enabled = !Boolean(settings.reaction_roles?.enabled);
  settings.set("reaction_roles.enabled", enabled);
  await settings.save();
  return enabled
    ? "`SYSTEM 128 // ROLE PANELS ENABLED` — members can now use role panels."
    : "`SYSTEM 128 // ROLE PANELS DISABLED` — panels are paused until you enable them again.";
}

/**
 * Resolve and validate a role for a panel
 * @param {import("discord.js").Guild} guild
 * @param {import("discord.js").Role} role
 */
function validatePanelRole(guild, role) {
  if (!role) return "Select a valid role.";
  if (role.id === guild.id) return "You cannot assign the @everyone role.";
  if (role.managed) return "I cannot assign roles managed by integrations.";
  if (!guild.members.me.permissions.has("ManageRoles")) return "I don't have the `ManageRoles` permission.";
  if (role.position >= guild.members.me.roles.highest.position) {
    return "That role is above my highest role — move my role higher first.";
  }
  return null;
}

function parseEmoteInput(input) {
  if (!input || !String(input).trim()) return null;
  const parsed = parseEmoji(String(input).trim());
  if (!parsed) return { error: "Invalid emoji." };
  const emote = parsed.id ? parsed.id : parsed.name;
  if (!emote) return { error: "Invalid emoji." };
  return { emote, parsed };
}

async function createRolePanel(guild, settings, channel, mode, behavior, title, description, source) {
  if (!channel || !channel.isTextBased()) return "Mention a valid text channel.";
  const modeNorm = String(mode || "").toUpperCase();
  const behaviorNorm = String(behavior || "").toUpperCase();
  if (!MODES.includes(modeNorm)) return `Invalid mode. Use one of: ${MODES.join(", ")}`;
  if (!BEHAVIORS.includes(behaviorNorm)) return `Invalid behavior. Use one of: ${BEHAVIORS.join(", ")}`;

  if (!settings.reaction_roles?.enabled) {
    return "Role panels are disabled. Run `rr toggle` first (or it is off by default).";
  }

  const me = guild.members.me;
  const perms = channel.permissionsFor(me);
  const needed = ["SendMessages", "EmbedLinks"];
  if (modeNorm === "REACTION") needed.push("AddReactions", "ReadMessageHistory");
  if (!perms.has(needed)) return `I need these permissions in ${channel.toString()}: ${needed.join(", ")}`;

  let sent;
  try {
    const placeholder = new EmbedBuilder()
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setDescription("`SYSTEM 128 // INITIALIZING ROLE PANEL...`");
    sent = await channel.send({ embeds: [placeholder] });
  } catch {
    return `Failed to send the panel message in ${channel.toString()}.`;
  }

  const panel = await createPanel({
    guildId: guild.id,
    channelId: channel.id,
    messageId: sent.id,
    mode: modeNorm,
    behavior: behaviorNorm,
    title: title ? title.slice(0, 256) : `Role Panel`,
    description: description ? description.slice(0, 4096) : "Choose your roles below.",
  });

  await refreshPanelMessage(source.client, panel);
  return `\`SYSTEM 128 // PANEL CREATED\` — ${modeNorm} / ${behaviorNorm}\n> Message ID: \`${sent.id}\` in ${channel.toString()}\n> Add roles with \`rr add ${sent.id} <role> [label] [emoji] [style]\`.`;
}

async function addRoleToPanel(guild, settings, panel, role, label, emojiInput, style, client) {
  if (!panel) return "No role panel found with that message ID.";
  const error = validatePanelRole(guild, role);
  if (error) return error;

  const mode = panel.mode || "REACTION";
  const parsed = parseEmoteInput(emojiInput);
  if (parsed?.error) return parsed.error;
  if (mode === "REACTION" && !parsed?.emote) {
    return "Reaction panels need an emoji. Example: `rr add <messageId> <role> <label> 🎉`";
  }
  if (parsed?.emote && /^\d{15,21}$/.test(parsed.emote) && !guild.emojis.cache.has(parsed.emote)) {
    return "That custom emoji does not belong to this server.";
  }

  let styleNorm;
  if (style) {
    styleNorm = String(style).toLowerCase();
    if (!STYLES.includes(styleNorm)) return `Invalid button style. Use one of: ${STYLES.join(", ")}`;
  }

  const entry = {
    emote: parsed?.emote || "",
    role_id: role.id,
    label: (label || role.name).slice(0, 80),
    style: styleNorm,
  };

  const updated = await addPanelRole(panel.message_id, entry);
  if (!updated) return "Failed to update the panel data.";

  if (mode === "REACTION") {
    const channel =
      guild.channels.cache.get(updated.channel_id) || (await guild.channels.fetch(updated.channel_id).catch(() => null));
    const message = channel ? await channel.messages.fetch(updated.message_id).catch(() => null) : null;
    if (message) {
      await message.react(entry.emote).catch(() => {});
    }
  }

  await refreshPanelMessage(client, updated);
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
    .setFooter({ text: "Use rr help for usage" });

  if (panels.length === 0) {
    embed.setDescription("No role panels configured. Create one with `rr create`.");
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
          "Create a role panel message; members claim roles by reacting, clicking buttons, or using a select menu.\n\n" +
            "**Modes**\n" +
            "`REACTION` — classic emoji reactions (add emoji when adding roles)\n" +
            "`BUTTON` — clickable role buttons\n" +
            "`SELECT` — dropdown role selector\n\n" +
            "**Behaviors**\n" +
            "`TOGGLE` — select again to add/remove\n" +
            "`UNIQUE` — only one role from the panel at a time\n" +
            "`ADD` — only grants roles\n" +
            "`REMOVE` — only removes roles\n\n" +
            "**Commands**\n" +
            "`rr toggle` — enable/disable role panels (off by default)\n" +
            "`rr create <#channel> <mode> <behavior> [title | description]` — create a panel\n" +
            "`rr add <messageId> <role> [label] [emoji] [style]` — add a role (styles: primary, secondary, success, danger)\n" +
            "`rr remove <messageId> <role>` — remove a role\n" +
            "`rr list` — list panels\n" +
            "`rr delete <messageId>` — delete a panel\n\n" +
            "Slash equivalents are available with `/rr`."
        )
        .setFooter({ text: "SYSTEM 128 // Chilling Domain" }),
    ],
  };
}
