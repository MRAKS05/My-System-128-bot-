const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ModalBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  parseEmoji,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { getSettings } = require("@schemas/Guild");
const {
  createPanel,
  getPanelByMessage,
  updatePanel,
  setPanelRoles,
  deletePanel,
} = require("@schemas/ReactionRoles");
const { ACCENT_PRESETS, accentCard } = require("@helpers/Cards");
const {
  createSession,
  getOwnedSession,
  deleteSession,
  respondEphemeral,
  updateEditor,
  deleteEditor,
} = require("@helpers/BuilderSession");
const {
  parseStoredEmoji,
  resolveButtonStyle,
  refreshPanelMessage,
  ensurePanelReactions,
} = require("@helpers/RolePanels");
const { validateRoleForPanel, validatePanelEntries } = require("@helpers/RolePanelRules");
const { error } = require("@helpers/Logger");

const LAYOUT_OPTIONS = [
  { label: "Select menu (recommended)", value: "SELECT", description: "Dropdown menu for picking roles" },
  { label: "Buttons", value: "BUTTON", description: "Clickable role buttons" },
  { label: "Reactions", value: "REACTION", description: "Emoji reactions (unique emoji per role)" },
];

const BEHAVIOR_OPTIONS = [
  { label: "Toggle (pick any)", value: "TOGGLE", description: "Members pick any combination of roles" },
  { label: "One choice (swap)", value: "UNIQUE", description: "Only one role from this panel at a time" },
  { label: "Add only", value: "ADD", description: "Members can only add roles" },
  { label: "Remove only", value: "REMOVE", description: "Members can only remove roles" },
];

const STYLES = ["primary", "secondary", "success", "danger"];

function createDraft(channelId = null) {
  return {
    mode: "create",
    panelMessageId: null,
    channelId: channelId || null,
    title: "Role Panel",
    description: "Choose your roles below.",
    color: null,
    roles: [],
    layout: "SELECT",
    behavior: "TOGGLE",
    error: null,
    notice: null,
  };
}

function draftFromPanel(panel) {
  return {
    mode: "edit",
    panelMessageId: panel.message_id,
    channelId: panel.channel_id,
    title: panel.title || "Role Panel",
    description: panel.description || "",
    color: panel.color || null,
    roles: (panel.roles || []).map((entry) => ({
      role_id: entry.role_id,
      label: entry.label || "",
      emote: entry.emote || "",
      style: entry.style || "",
      description: entry.description || "",
    })),
    layout: panel.mode || "SELECT",
    behavior: panel.behavior || "TOGGLE",
    error: null,
    notice: null,
  };
}

function layoutLabel(layout) {
  return LAYOUT_OPTIONS.find((entry) => entry.value === layout)?.label || layout;
}

function behaviorLabel(behavior) {
  return BEHAVIOR_OPTIONS.find((entry) => entry.value === behavior)?.label || behavior;
}

function emoteInputValue(guild, emote) {
  if (!emote) return "";
  if (/^\d{15,21}$/.test(emote)) {
    const emoji = guild?.emojis?.cache?.get(emote);
    return emoji ? emoji.toString() : "";
  }
  return emote;
}

function parseEmoteInput(input, guild) {
  const raw = String(input || "").trim();
  if (!raw) return { emote: "" };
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

function buildPreviewRows(draft, guild) {
  const entries = draft.roles.filter((entry) => entry.role_id);
  if (!entries.length) return [];
  if (draft.layout === "SELECT") {
    const menu = new StringSelectMenuBuilder()
      .setCustomId("rpb:preview:select")
      .setPlaceholder("Preview: select your roles")
      .setMinValues(0)
      .setMaxValues(draft.behavior === "UNIQUE" ? 1 : Math.min(entries.length, 25))
      .addOptions(
        entries.slice(0, 25).map((entry) => {
          const role = guild.roles.cache.get(entry.role_id);
          const option = {
            label: String(entry.label || role?.name || "Role").slice(0, 100),
            value: entry.role_id,
          };
          if (entry.description) option.description = String(entry.description).slice(0, 100);
          const emoji = parseStoredEmoji(entry.emote);
          if (emoji) option.emoji = emoji;
          return option;
        })
      )
      .setDisabled(true);
    return [new ActionRowBuilder().addComponents(menu)];
  }
  if (draft.layout === "BUTTON") {
    const row = new ActionRowBuilder();
    entries.slice(0, 5).forEach((entry, index) => {
      const role = guild.roles.cache.get(entry.role_id);
      const button = new ButtonBuilder()
        .setCustomId(`rpb:preview:btn:${index}:${entry.role_id}`)
        .setLabel(String(entry.label || role?.name || "Role").slice(0, 80))
        .setStyle(resolveButtonStyle(entry.style))
        .setDisabled(true);
      const emoji = parseStoredEmoji(entry.emote);
      if (emoji) button.setEmoji(emoji);
      row.addComponents(button);
    });
    return [row];
  }
  return [];
}

function buildControls(session, guild) {
  const sid = session.id;
  const data = session.data;
  const rows = [];

  const channelMenu = new ChannelSelectMenuBuilder()
    .setCustomId(`rpb:channel:${sid}`)
    .setPlaceholder(data.channelId ? `Post channel: #${guild.channels.cache.get(data.channelId)?.name || data.channelId}` : "Choose a channel to post in...")
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setMinValues(1)
    .setMaxValues(1);
  if (data.channelId && guild.channels.cache.has(data.channelId)) channelMenu.addDefaultChannels(data.channelId);
  if (data.mode === "edit") channelMenu.setDisabled(true);
  rows.push(new ActionRowBuilder().addComponents(channelMenu));

  const roleLimit = data.layout === "REACTION" ? 20 : 25;
  const roleMenu = new RoleSelectMenuBuilder()
    .setCustomId(`rpb:roles:${sid}`)
    .setPlaceholder(data.roles.length >= roleLimit ? `Panel is full (${roleLimit} roles max)` : "Add roles to this panel...")
    .setMinValues(1)
    .setMaxValues(25);
  if (data.roles.length >= roleLimit) roleMenu.setDisabled(true);
  rows.push(new ActionRowBuilder().addComponents(roleMenu));

  rows.push(
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`rpb:layout:${sid}`)
        .setPlaceholder(`Layout: ${layoutLabel(data.layout)}`)
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(
          LAYOUT_OPTIONS.map((option) => ({
            label: option.label.slice(0, 100),
            value: option.value,
            description: option.description.slice(0, 100),
            default: data.layout === option.value,
          }))
        )
    )
  );

  rows.push(
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`rpb:behavior:${sid}`)
        .setPlaceholder(`Behaviour: ${behaviorLabel(data.behavior)}`)
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(
          BEHAVIOR_OPTIONS.map((option) => ({
            label: option.label.slice(0, 100),
            value: option.value,
            description: option.description.slice(0, 100),
            default: data.behavior === option.value,
          }))
        )
    )
  );

  const accentOptions = [
    { label: "Default accent", value: "default", default: !data.color },
    ...ACCENT_PRESETS.map((preset) => ({
      label: `${preset.name} (${preset.value})`,
      value: preset.value,
      default: String(data.color || "").toUpperCase() === preset.value.toUpperCase(),
    })),
  ];
  rows.push(
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`rpb:accent:${sid}`)
        .setPlaceholder("Accent colour preset")
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(accentOptions.map((option) => ({ ...option, label: option.label.slice(0, 100) })))
    )
  );

  if (data.roles.length > 0) {
    const editOptions = data.roles.slice(0, 25).map((entry) => {
      const role = guild.roles.cache.get(entry.role_id);
      const label = String(entry.label || role?.name || entry.role_id).slice(0, 100);
      const bits = [];
      if (entry.emote) bits.push(entry.emote);
      if (entry.style) bits.push(entry.style);
      if (entry.description) bits.push(entry.description);
      return {
        label,
        value: entry.role_id,
        description: (bits.join(" · ") || "Edit label, emoji, description or style").slice(0, 100),
      };
    });
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`rpb:editrole:${sid}`)
          .setPlaceholder("Edit a role's label, emoji, description or style...")
          .setMinValues(1)
          .setMaxValues(1)
          .addOptions(editOptions)
      )
    );
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`rpb:removerole:${sid}`)
          .setPlaceholder("Remove a role from the panel...")
          .setMinValues(1)
          .setMaxValues(1)
          .addOptions(editOptions)
      )
    );
  }

  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`rpb:look:${sid}`).setLabel("Look").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`rpb:post:${sid}`)
        .setLabel(data.mode === "edit" ? "Save changes" : "Save & Post")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`rpb:close:${sid}`).setLabel("Close").setStyle(ButtonStyle.Danger)
    )
  );

  return rows;
}

function buildPreviewCard(session, guild) {
  const data = session.data;
  const previewBody = [];
  if (data.description) previewBody.push(String(data.description));

  if (data.roles.length > 0) {
    const lines = data.roles.slice(0, 25).map((entry) => {
      const role = guild.roles.cache.get(entry.role_id);
      const issue = validateRoleForPanel(guild, role);
      const emoji = entry.emote
        ? /^\d{15,21}$/.test(entry.emote)
          ? guild.emojis.cache.get(entry.emote)?.toString() || ""
          : entry.emote
        : "";
      const label = entry.label || role?.name || "Role";
      const target = role ? role.toString() : `<@&${entry.role_id}>`;
      if (issue) return `⚠ ${emoji ? `${emoji} ` : ""}**${label}** — ${target}\n-# ${issue}`;
      return `• ${emoji ? `${emoji} ` : ""}**${label}** — ${target}`;
    });
    previewBody.push(lines.join("\n"));
  } else {
    previewBody.push("No roles added yet — use the role selector below.");
  }

  previewBody.push(
    data.layout === "REACTION"
      ? "-# Layout: reactions — members react with each role's emoji."
      : "-# Live preview controls are disabled; use the controls card underneath."
  );

  return accentCard({
    accent: data.color || EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // ROLE PANEL PREVIEW",
    heading: data.title || "Role Panel",
    body: previewBody,
    rows: buildPreviewRows(data, guild),
    footer: "SYSTEM 128 // live preview · editor expires after 15 minutes",
  });
}

function buildControlsCard(session, guild) {
  const data = session.data;
  const channelText = data.channelId
    ? guild.channels.cache.get(data.channelId)?.toString() || `<#${data.channelId}>`
    : "not chosen yet";
  const status = [
    `**Builder controls** · **Channel:** ${channelText} · **Layout:** ${layoutLabel(data.layout)} · **Behaviour:** ${behaviorLabel(data.behavior)}`,
  ];
  if (data.error) status.push(`**Error:** ${data.error}`);
  if (data.notice) status.push(`**Saved:** ${data.notice}`);
  if (data.mode === "edit") status.push(`-# Editing posted panel \`${data.panelMessageId}\` (channel cannot be moved).`);

  return accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    body: status.join("\n"),
    rows: buildControls(session, guild),
    compact: true,
  });
}

function buildEditorCards(session, guild) {
  return [buildPreviewCard(session, guild), buildControlsCard(session, guild)];
}

function buildLookModal(session) {
  const data = session.data;
  return new ModalBuilder()
    .setCustomId(`rpb:lookmodal:${session.id}`)
    .setTitle("Role panel look")
    .addComponents(
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("title")
            .setLabel("Panel title")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(200)
            .setRequired(false),
          String(data.title || "").slice(0, 200)
        )
      ),
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("description")
            .setLabel("Panel description")
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(1000)
            .setRequired(false),
          String(data.description || "").slice(0, 1000)
        )
      ),
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("accent")
            .setLabel("Accent hex colour (blank = default)")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(7)
            .setRequired(false)
            .setPlaceholder("#5865F2"),
          String(data.color || "").slice(0, 7)
        )
      )
    );
}

function inputWithValue(builder, value) {
  const text = String(value ?? "");
  if (text.length > 0) builder.setValue(text);
  return builder;
}

function buildRoleModal(session, entry, guild) {
  return new ModalBuilder()
    .setCustomId(`rpb:rolemodal:${session.id}:${entry.role_id}`)
    .setTitle("Edit panel role")
    .addComponents(
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("label")
            .setLabel("Label")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(80)
            .setRequired(false),
          String(entry.label || guild.roles.cache.get(entry.role_id)?.name || "").slice(0, 80)
        )
      ),
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("emoji")
            .setLabel("Emoji (optional)")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(100)
            .setRequired(false),
          emoteInputValue(guild, entry.emote).slice(0, 100)
        )
      ),
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("description")
            .setLabel("Description (select option, optional)")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(100)
            .setRequired(false),
          String(entry.description || "").slice(0, 100)
        )
      ),
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("style")
            .setLabel("Button style (optional)")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(20)
            .setRequired(false),
          String(entry.style || "").slice(0, 20)
        )
      )
    );
}

async function openCreateEditor(interaction, channel) {
  const session = createSession({
    type: "rpb",
    guildId: interaction.guildId,
    userId: interaction.user.id,
    data: createDraft(channel?.id || null),
  });
  return updateEditor(interaction, buildEditorCards(session, interaction.guild));
}

async function openManageEditor(interaction, panel) {
  const session = createSession({
    type: "rpb",
    guildId: interaction.guildId,
    userId: interaction.user.id,
    data: draftFromPanel(panel),
  });
  return updateEditor(interaction, buildEditorCards(session, interaction.guild));
}

function buildManageSelector(panels, guild) {
  const options = panels.slice(0, 25).map((panel) => {
    const channel = guild.channels.cache.get(panel.channel_id);
    return {
      label: `${panel.title || "Role Panel"}`.slice(0, 100),
      value: panel.message_id,
      description: `${channel ? `#${channel.name}` : panel.channel_id} · ${panel.mode} / ${panel.behavior} · ${(panel.roles || []).length} role(s)`.slice(0, 100),
    };
  });
  const row = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("rpb:manage")
      .setPlaceholder("Choose a role panel to manage...")
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(options)
  );
  return accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // ROLE PANEL BUILDER",
    heading: "Manage role panels",
    body: panels.length
      ? "Select an existing panel to edit its look, roles, layout or behaviour."
      : "No role panels configured yet. Use `/rr create` to build one.",
    rows: panels.length ? [row] : [],
    footer: "SYSTEM 128 // role panel manager",
  });
}

function clearMessages(data) {
  data.error = null;
  data.notice = null;
}

function applyLookModal(interaction, session) {
  const data = session.data;
  const title = interaction.fields.getTextInputValue("title").trim();
  const description = interaction.fields.getTextInputValue("description").trim();
  const accent = interaction.fields.getTextInputValue("accent").trim();
  if (accent && !/^#[0-9a-fA-F]{6}$/.test(accent)) {
    data.error = "Accent must be a 6-digit hex colour like `#5865F2`.";
    return;
  }
  data.title = title ? title.slice(0, 200) : "Role Panel";
  data.description = description ? description.slice(0, 1000) : "";
  data.color = accent || null;
  clearMessages(data);
}

function applyRoleModal(interaction, session, roleId, guild) {
  const data = session.data;
  const entry = data.roles.find((item) => item.role_id === roleId);
  if (!entry) {
    data.error = "That role is no longer in the panel draft.";
    return;
  }
  const parsed = parseEmoteInput(interaction.fields.getTextInputValue("emoji"), guild);
  if (parsed.error) {
    data.error = parsed.error;
    return;
  }
  const style = interaction.fields.getTextInputValue("style").trim().toLowerCase();
  if (style && !STYLES.includes(style)) {
    data.error = "Button style must be one of: primary, secondary, success, danger.";
    return;
  }
  const role = guild.roles.cache.get(roleId);
  const label = interaction.fields.getTextInputValue("label").trim();
  entry.label = (label || entry.label || role?.name || "Role").slice(0, 80);
  entry.emote = parsed.emote;
  entry.description = interaction.fields.getTextInputValue("description").trim().slice(0, 100);
  entry.style = style;
  clearMessages(data);
}

async function addSelectedRoles(interaction, session, guild) {
  const data = session.data;
  const existing = new Set(data.roles.map((entry) => entry.role_id));
  const skipped = [];
  const roleLimit = data.layout === "REACTION" ? 20 : 25;
  let added = 0;
  for (const roleId of (interaction.values || []).slice(0, 25)) {
    if (existing.has(roleId)) continue;
    if (data.roles.length >= roleLimit) {
      data.error = `${layoutLabel(data.layout)} panels can contain at most ${roleLimit} roles.`;
      break;
    }
    const role = guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
    const issue = validateRoleForPanel(guild, role);
    if (issue) {
      skipped.push(`${role ? role.toString() : `\`${roleId}\``}: ${issue}`);
      continue;
    }
    data.roles.push({
      role_id: role.id,
      label: role.name.slice(0, 80),
      emote: "",
      style: "",
      description: "",
    });
    existing.add(roleId);
    added += 1;
  }
  clearMessages(data);
  if (skipped.length) data.error = `Skipped unsafe role(s): ${skipped.slice(0, 3).join("; ")}`.slice(0, 500);
  else if (added) data.notice = `Added ${added} role(s).`;
}

async function saveDraft(interaction, session, guild) {
  const data = session.data;
  const settings = await getSettings(guild);
  if (!settings.reaction_roles?.enabled) {
    data.error = "Role panels are disabled. Enable them with `/rr toggle` first.";
    data.notice = null;
    return;
  }

  if (!data.channelId) {
    data.error = "Choose a valid text channel for the panel first.";
    data.notice = null;
    return;
  }
  const channel =
    guild.channels.cache.get(data.channelId) || (await guild.channels.fetch(data.channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    data.error = "Choose a valid text channel for the panel first.";
    data.notice = null;
    return;
  }

  if (data.roles.length === 0) {
    data.error = "Add at least one role to the panel.";
    data.notice = null;
    return;
  }
  const maxRoles = data.layout === "REACTION" ? 20 : 25;
  if (data.roles.length > maxRoles) {
    data.error = `${layoutLabel(data.layout)} panels support at most ${maxRoles} roles.`;
    data.notice = null;
    return;
  }

  const { valid, issues } = validatePanelEntries(guild, data.roles);
  if (issues.length > 0) {
    data.error = `Fix or remove these roles first: ${issues
      .slice(0, 3)
      .map((item) => `${item.label} (${item.issue})`)
      .join("; ")}`.slice(0, 500);
    data.notice = null;
    return;
  }
  const entries = valid.map((item) => ({
    role_id: item.entry.role_id,
    label: (item.entry.label || item.role.name || "Role").slice(0, 80),
    emote: item.entry.emote || "",
    style: item.entry.style || "",
    description: (item.entry.description || "").slice(0, 100),
  }));

  if (data.layout === "REACTION") {
    const seen = new Set();
    for (const entry of entries) {
      if (!entry.emote) {
        data.error = "Reaction panels need an emoji for every role. Edit a role to set one.";
        data.notice = null;
        return;
      }
      if (seen.has(entry.emote)) {
        data.error = "Reaction panels need a unique emoji per role.";
        data.notice = null;
        return;
      }
      seen.add(entry.emote);
    }
  }

  const me = guild.members.me;
  if (!me) {
    data.error = "I could not resolve my server member.";
    data.notice = null;
    return;
  }
  const needed = ["ViewChannel", "SendMessages", "EmbedLinks"];
  if (data.layout === "REACTION") needed.push("AddReactions", "ReadMessageHistory", "ManageMessages");
  const perms = channel.permissionsFor(me);
  if (!perms || !perms.has(needed)) {
    data.error = `I need these permissions in ${channel.toString()}: ${needed.join(", ")}.`;
    data.notice = null;
    return;
  }

  const title = (data.title || "Role Panel").slice(0, 256);
  const description = (data.description || "").slice(0, 1000);
  const color = data.color || null;

  if (data.mode === "create") {
    let sent;
    try {
      sent = await channel.send({
        content: "`SYSTEM 128 // ROLE PANEL`\nBuilding panel...",
        allowedMentions: { parse: [] },
      });
    } catch {
      data.error = `Failed to send the panel message in ${channel.toString()}.`;
      data.notice = null;
      return;
    }

    try {
      const created = await createPanel({
        guildId: guild.id,
        channelId: channel.id,
        messageId: sent.id,
        mode: data.layout,
        behavior: data.behavior,
        title,
        description,
        color,
      });
      const panel = await setPanelRoles(created.message_id, entries);
      const refreshed = await refreshPanelMessage(interaction.client, panel);
      if (!refreshed) {
        await sent.delete().catch(() => {});
        await deletePanel(sent.id).catch(() => {});
        data.error = "Failed to render the panel message. Check my permissions and try again.";
        data.notice = null;
        return;
      }
      if (data.layout === "REACTION") {
        const message = await channel.messages.fetch(sent.id).catch(() => null);
        if (message) await ensurePanelReactions(message, panel, guild);
      }
      data.mode = "edit";
      data.panelMessageId = sent.id;
      data.channelId = channel.id;
      data.error = null;
      data.notice = `Panel posted in ${channel.toString()} — ${sent.url}`;
    } catch (ex) {
      error("rolePanelBuilder create", ex);
      await sent.delete().catch(() => {});
      await deletePanel(sent.id).catch(() => {});
      data.error = "Failed to create the panel. The placeholder message was removed.";
      data.notice = null;
    }
    return;
  }

  const existing = await getPanelByMessage(data.panelMessageId);
  if (!existing || existing.guild_id !== guild.id) {
    data.error = "That posted panel no longer exists.";
    data.notice = null;
    return;
  }
  const updated = await updatePanel(existing.message_id, {
    mode: data.layout,
    behavior: data.behavior,
    title,
    description,
    color,
    roles: entries,
  });
  if (!updated) {
    data.error = "Failed to save the panel data.";
    data.notice = null;
    return;
  }
  const refreshed = await refreshPanelMessage(interaction.client, updated);
  if (!refreshed) {
    data.error = "Failed to update the panel message. Check my permissions in the panel channel.";
    data.notice = null;
    return;
  }
  if (data.layout === "REACTION") {
    const panelChannel =
      guild.channels.cache.get(updated.channel_id) ||
      (await guild.channels.fetch(updated.channel_id).catch(() => null));
    const message = panelChannel?.isTextBased?.()
      ? await panelChannel.messages.fetch(updated.message_id).catch(() => null)
      : null;
    if (message) await ensurePanelReactions(message, updated, guild);
  }
  data.mode = "edit";
  data.channelId = updated.channel_id;
  data.error = null;
  data.notice = "Panel updated.";
}

/**
 * Handle role panel builder interactions
 * @param {import("discord.js").Interaction} interaction
 */
async function handleInteraction(interaction) {
  let session = null;
  try {
    if (!interaction.inGuild()) return;
    const parts = interaction.customId.split(":");
    const action = parts[1];

    if (action === "manage") {
      if (!interaction.isStringSelectMenu()) return;
      await interaction.deferUpdate().catch(() => {});
      const messageId = interaction.values[0];
      const panel = await getPanelByMessage(messageId);
      if (!panel || panel.guild_id !== interaction.guildId) {
        return respondEphemeral(interaction, "That role panel no longer exists.");
      }
      const newSession = createSession({
        type: "rpb",
        guildId: interaction.guildId,
        userId: interaction.user.id,
        data: draftFromPanel(panel),
      });
      return updateEditor(interaction, buildEditorCards(newSession, interaction.guild));
    }

    const sid = parts[2];
    const owned = getOwnedSession(interaction, sid, "rpb");
    if (!owned.session) return respondEphemeral(interaction, owned.error);
    session = owned.session;
    const guild = interaction.guild;
    const data = session.data;

    if (interaction.isButton()) {
      if (action === "look") return interaction.showModal(buildLookModal(session));
      if (action === "close") {
        deleteSession(session.id);
        return deleteEditor(interaction);
      }
      if (action === "post") {
        await interaction.deferUpdate().catch(() => {});
        await saveDraft(interaction, session, guild);
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      return;
    }

    if (interaction.isModalSubmit()) {
      if (action === "lookmodal") {
        applyLookModal(interaction, session);
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      if (action === "rolemodal") {
        const roleId = parts.slice(3).join(":");
        applyRoleModal(interaction, session, roleId, guild);
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      return;
    }

    if (interaction.isChannelSelectMenu()) {
      if (action !== "channel") return;
      if (data.mode === "edit") {
        data.error = "Moving an existing panel is not supported; create a new panel instead.";
      } else {
        data.channelId = interaction.values[0];
        clearMessages(data);
        data.notice = `Channel set to ${guild.channels.cache.get(data.channelId)?.toString() || `<#${data.channelId}>`}.`;
      }
      return updateEditor(interaction, buildEditorCards(session, guild));
    }

    if (interaction.isRoleSelectMenu()) {
      if (action !== "roles") return;
      await addSelectedRoles(interaction, session, guild);
      return updateEditor(interaction, buildEditorCards(session, guild));
    }

    if (interaction.isStringSelectMenu()) {
      if (action === "layout") {
        data.layout = interaction.values[0];
        clearMessages(data);
        data.notice = `Layout set to ${layoutLabel(data.layout)}.`;
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      if (action === "behavior") {
        data.behavior = interaction.values[0];
        clearMessages(data);
        data.notice = `Behaviour set to ${behaviorLabel(data.behavior)}.`;
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      if (action === "accent") {
        data.color = interaction.values[0] === "default" ? null : interaction.values[0];
        clearMessages(data);
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      if (action === "editrole") {
        const roleId = interaction.values[0];
        const entry = data.roles.find((item) => item.role_id === roleId);
        if (!entry) {
          data.error = "That role is no longer in the panel draft.";
          return updateEditor(interaction, buildEditorCards(session, guild));
        }
        return interaction.showModal(buildRoleModal(session, entry, guild));
      }
      if (action === "removerole") {
        const roleId = interaction.values[0];
        const role = guild.roles.cache.get(roleId);
        const before = data.roles.length;
        data.roles = data.roles.filter((item) => item.role_id !== roleId);
        clearMessages(data);
        if (data.roles.length < before) {
          data.notice = `Removed ${role ? role.toString() : `\`${roleId}\``} from the panel draft.`;
        }
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
    }
  } catch (ex) {
    error("rolePanelBuilder", ex);
    if (session) {
      session.data.error = "Something went wrong while updating the editor. Please try again.";
      try {
        if (interaction.deferred || interaction.replied) {
          return await updateEditor(interaction, buildEditorCards(session, interaction.guild));
        }
      } catch {
        // fall through to ephemeral error
      }
    }
    await respondEphemeral(interaction, "Something went wrong while updating the role panel editor.");
  }
}

module.exports = {
  handleInteraction,
  openCreateEditor,
  openManageEditor,
  buildManageSelector,
};
