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
const { ACCENT_PRESETS, MAX_TEXT_CHARS, accentCard, editV2, sendV2 } = require("@helpers/Cards");
const {
  createSession,
  getOwnedSession,
  deleteSession,
  respondEphemeral,
  updateEditor,
  deleteEditor,
} = require("@helpers/BuilderSession");
const { getSettings } = require("@schemas/Guild");
const { createPanel, setPanelRoles, deletePanel, getPanelByMessage } = require("@schemas/ReactionRoles");
const { getEmbedRecord, listEmbedRecords, saveEmbedRecord, deleteEmbedRecord } = require("@schemas/EmbedMessages");
const { buildRoleRows, ensurePanelReactions, displayEmoji } = require("@helpers/RolePanels");
const { resolveRoleForPanel, validatePanelEntries } = require("@helpers/RolePanelRules");
const { error } = require("@helpers/Logger");

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|mp4|webm|mov)$/i;
const BUTTON_STYLES = ["primary", "secondary", "success", "danger"];
const BRAND_EYEBROW = "SYSTEM 128 // TRANSMISSION";
const BRAND_FOOTER = "SYSTEM 128 // Chilling Domain";

const ROLE_LAYOUTS = [
  { label: "Role buttons", value: "BUTTON", description: "Clickable buttons that grant/remove roles" },
  { label: "Role dropdown", value: "SELECT", description: "Select menu for roles" },
  { label: "Role reactions", value: "REACTION", description: "Emoji reactions added to the embed" },
];

const ROLE_BEHAVIORS = [
  { label: "Toggle (pick any)", value: "TOGGLE", description: "Add or remove roles freely" },
  { label: "One choice (swap)", value: "UNIQUE", description: "Only one role at a time" },
  { label: "Add only", value: "ADD", description: "Only grant roles" },
  { label: "Remove only", value: "REMOVE", description: "Only remove roles" },
];

const ROLE_LIMITS = { BUTTON: 20, SELECT: 25, REACTION: 20 };
const REACTION_EMOJIS = [
  "1️⃣",
  "2️⃣",
  "3️⃣",
  "4️⃣",
  "5️⃣",
  "6️⃣",
  "7️⃣",
  "8️⃣",
  "9️⃣",
  "🔟",
  "🟥",
  "🟧",
  "🟨",
  "🟩",
  "🟦",
  "🟪",
  "⬛",
  "⬜",
  "🟫",
  "💠",
];

function createDraft(channelId = null) {
  return {
    mode: "create",
    messageId: null,
    channelId: channelId || null,
    accent: EMBED_COLORS.BOT_EMBED,
    heading: "",
    body: "",
    footer: "",
    images: [],
    buttons: [],
    roles: [],
    roleLayout: "BUTTON",
    roleBehavior: "TOGGLE",
    error: null,
    notice: null,
    sentCount: 0,
  };
}

function draftFromRecord(record) {
  const draft = createDraft(record.channel_id);
  draft.mode = "edit";
  draft.messageId = record.message_id;
  draft.accent = record.accent || EMBED_COLORS.BOT_EMBED;
  draft.heading = record.heading || "";
  draft.body = record.body || "";
  draft.footer = record.footer || "";
  draft.images = Array.isArray(record.images) ? record.images.slice(0, 10) : [];
  draft.buttons = (record.buttons || []).map((item) => ({
    label: item.label || "Open",
    url: item.url,
    emoji: item.emoji ?? null,
    style: item.style || "",
  }));
  draft.roles = (record.roles || []).map((entry) => ({
    role_id: entry.role_id,
    label: entry.label || "",
    emote: entry.emote || "",
    style: entry.style || "secondary",
    description: entry.description || "",
  }));
  draft.roleLayout = record.role_layout || "BUTTON";
  draft.roleBehavior = record.role_behavior || "TOGGLE";
  return draft;
}

function roleLayoutLabel(layout) {
  return ROLE_LAYOUTS.find((item) => item.value === layout)?.label || layout;
}

function roleBehaviorLabel(behavior) {
  return ROLE_BEHAVIORS.find((item) => item.value === behavior)?.label || behavior;
}

function roleLimitFor(layout) {
  return ROLE_LIMITS[layout] || 25;
}

function defaultReactionEmoji(index) {
  return REACTION_EMOJIS[index] || "💠";
}

function effectiveRoleEmote(data, entry, index) {
  if (entry?.emote) return entry.emote;
  return data.roleLayout === "REACTION" ? defaultReactionEmoji(index) : "";
}

function roleEmoteInputValue(guild, emote) {
  if (!emote) return "";
  if (/^\d{15,21}$/.test(emote)) {
    const custom = guild?.emojis?.cache?.get(emote);
    return custom ? custom.toString() : emote;
  }
  return emote;
}

function parseRoleEmojiInput(input, guild) {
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

function totalText(data) {
  const buttonText = (data.buttons || []).reduce((sum, item) => sum + String(item.label || "").length, 0);
  const roleText = (data.roles || []).reduce((sum, item) => sum + String(item.label || "").length, 0);
  return (
    String(data.heading || "").length +
    String(data.body || "").length +
    String(data.footer || "").length +
    buttonText +
    roleText
  );
}

function clearMessages(data) {
  data.error = null;
  data.notice = null;
}

function parseHttpsUrl(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return url;
  } catch {
    return null;
  }
}

function parseEmojiInput(raw, guild) {
  const text = String(raw || "").trim();
  if (!text) return { emoji: null };
  if (/^\d{15,21}$/.test(text)) {
    if (!guild.emojis.cache.has(text)) return { error: "That custom emoji does not belong to this server." };
    return { emoji: { id: text } };
  }
  const parsed = parseEmoji(text);
  if (!parsed) return { error: "Invalid emoji." };
  if (parsed.id) {
    if (!guild.emojis.cache.has(parsed.id)) return { error: "That custom emoji does not belong to this server." };
    return { emoji: { id: parsed.id } };
  }
  if (!parsed.name) return { error: "Invalid emoji." };
  return { emoji: parsed.name };
}

function buildRoleEntries(data) {
  return (data.roles || []).map((entry, index) => ({
    role_id: entry.role_id,
    label: String(entry.label || "Role").slice(0, 80),
    emote: effectiveRoleEmote(data, entry, index),
    style: entry.style || "secondary",
    description: entry.description || "",
  }));
}

function buildRolePreviewRows(data, guild) {
  if (!data.roles?.length || data.roleLayout === "REACTION") return [];
  const entries = buildRoleEntries(data);
  const previewEntries = data.roleLayout === "BUTTON" ? entries.slice(0, 3) : entries.slice(0, 25);
  const panel = {
    message_id: "preview",
    mode: data.roleLayout,
    behavior: data.roleBehavior,
    roles: previewEntries,
  };
  return buildRoleRows(panel, guild, previewEntries, { disabled: true });
}

function buildSentRoleRows(data, guild, messageId) {
  if (!data.roles?.length || data.roleLayout === "REACTION") return [];
  const entries = buildRoleEntries(data);
  const panel = {
    message_id: messageId,
    mode: data.roleLayout,
    behavior: data.roleBehavior,
    roles: entries,
  };
  return buildRoleRows(panel, guild, entries, { disabled: false });
}

function botAvatar(client) {
  try {
    return client?.user?.displayAvatarURL?.({ extension: "png", size: 128 }) || undefined;
  } catch {
    return undefined;
  }
}

function brandedFooter(footer) {
  const text = String(footer || "").trim();
  if (!text) return BRAND_FOOTER;
  if (/^system\s*128\s*\/\//i.test(text)) return text.slice(0, 1024);
  return `SYSTEM 128 // ${text}`.slice(0, 1024);
}

function buildEmbedCard(data, client, guild, messageId = null) {
  const bodyBlocks = [];
  if (data.body) bodyBlocks.push(data.body);
  if ((data.roles || []).length > 0 && data.roleLayout === "REACTION") {
    const entries = buildRoleEntries(data);
    bodyBlocks.push(
      `**React to claim a role:**\n${entries
        .map((entry) => `${displayEmoji(guild, entry.emote)}— **${entry.label}**`)
        .join("\n")}`
    );
  }
  return accentCard({
    accent: data.accent || EMBED_COLORS.BOT_EMBED,
    eyebrow: BRAND_EYEBROW,
    heading: data.heading || undefined,
    body: bodyBlocks.length > 0 ? bodyBlocks : undefined,
    media: data.images,
    links: (data.buttons || []).map((item) => ({ label: item.label, url: item.url, emoji: item.emoji || undefined })),
    rows: messageId && guild ? buildSentRoleRows(data, guild, messageId) : [],
    footer: brandedFooter(data.footer),
    thumbnail: botAvatar(client),
  });
}

function buildControls(session, guild) {
  const sid = session.id;
  const data = session.data;
  const rows = [];
  const limit = roleLimitFor(data.roleLayout);

  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`eb:content:${sid}`).setLabel("Content").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`eb:style:${sid}`).setLabel("Style").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`eb:images:${sid}`).setLabel("Images").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`eb:buttons:${sid}`).setLabel("Buttons").setStyle(ButtonStyle.Secondary)
    )
  );

  rows.push(
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`eb:accent:${sid}`)
        .setPlaceholder("Accent colour preset")
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(
          ACCENT_PRESETS.map((preset) => ({
            label: `${preset.name} (${preset.value})`.slice(0, 100),
            value: preset.value,
            default: String(data.accent || "").toUpperCase() === preset.value.toUpperCase(),
          }))
        )
    )
  );

  if ((data.buttons || []).length > 0) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`eb:removebtn:${sid}`)
          .setPlaceholder("Remove a link button...")
          .setMinValues(1)
          .setMaxValues(1)
          .addOptions(
            data.buttons.slice(0, 5).map((item, index) => ({
              label: String(item.label || `Button ${index + 1}`).slice(0, 100),
              value: String(index),
              description: String(item.url || "").slice(0, 100),
            }))
          )
      )
    );
  }

  const roleMenu = new RoleSelectMenuBuilder()
    .setCustomId(`eb:roles:${sid}`)
    .setPlaceholder(
      data.roles.length >= limit ? `Role limit reached (${limit})` : "Attach roles (buttons / dropdown / reactions)..."
    )
    .setMinValues(1)
    .setMaxValues(25);
  if (data.roles.length >= limit) roleMenu.setDisabled(true);
  rows.push(new ActionRowBuilder().addComponents(roleMenu));

  if ((data.roles || []).length > 0) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`eb:rolelayout:${sid}`)
          .setPlaceholder(`Role layout: ${roleLayoutLabel(data.roleLayout)}`)
          .setMinValues(1)
          .setMaxValues(1)
          .addOptions(
            ROLE_LAYOUTS.map((option) => ({
              label: option.label.slice(0, 100),
              value: option.value,
              description: option.description.slice(0, 100),
              default: data.roleLayout === option.value,
            }))
          )
      )
    );

    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`eb:rolebehavior:${sid}`)
          .setPlaceholder(`Role behaviour: ${roleBehaviorLabel(data.roleBehavior)}`)
          .setMinValues(1)
          .setMaxValues(1)
          .addOptions(
            ROLE_BEHAVIORS.map((option) => ({
              label: option.label.slice(0, 100),
              value: option.value,
              description: option.description.slice(0, 100),
              default: data.roleBehavior === option.value,
            }))
          )
      )
    );

    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`eb:roleedit:${sid}`)
          .setPlaceholder("Edit a role option (label / emoji / style)...")
          .setMinValues(1)
          .setMaxValues(1)
          .addOptions(
            data.roles.slice(0, 25).map((entry, index) => {
              const emote = effectiveRoleEmote(data, entry, index);
              const current = emote ? displayEmoji(guild, emote).trim() || "custom emoji" : "";
              const bits = [];
              if (current) bits.push(current);
              if (entry.style) bits.push(entry.style);
              if (entry.description) bits.push(entry.description);
              return {
                label: String(entry.label || "Role").slice(0, 100),
                value: entry.role_id,
                description: (bits.join(" · ") || "Edit label, emoji, description or style").slice(0, 100),
              };
            })
          )
      )
    );

    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`eb:removerole:${sid}`)
          .setPlaceholder("Remove a role from this embed...")
          .setMinValues(1)
          .setMaxValues(1)
          .addOptions(
            data.roles.slice(0, 25).map((entry) => ({
              label: String(entry.label || "Role").slice(0, 100),
              value: entry.role_id,
              description: "Remove this role option from the embed".slice(0, 100),
            }))
          )
      )
    );
  }

  const channelMenu = new ChannelSelectMenuBuilder()
    .setCustomId(`eb:channel:${sid}`)
    .setPlaceholder(
      data.mode === "edit"
        ? `Editing in #${guild.channels.cache.get(data.channelId)?.name || data.channelId} (channel locked)`
        : data.channelId
          ? `Destination: #${guild.channels.cache.get(data.channelId)?.name || data.channelId}`
          : "Choose a destination channel..."
    )
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setMinValues(1)
    .setMaxValues(1);
  if (data.channelId && guild.channels.cache.has(data.channelId)) channelMenu.addDefaultChannels(data.channelId);
  if (data.mode === "edit") channelMenu.setDisabled(true);
  rows.push(new ActionRowBuilder().addComponents(channelMenu));

  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`eb:send:${sid}`)
        .setLabel(data.mode === "edit" ? "Save changes" : "Send")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`eb:close:${sid}`).setLabel("Close").setStyle(ButtonStyle.Danger)
    )
  );

  return rows;
}

function buildPreviewCard(session, guild) {
  const data = session.data;
  const body = [data.body || "_No body yet — use **Content** to add a heading, body and footer._"];
  if ((data.roles || []).length > 0) {
    const entries = buildRoleEntries(data);
    const lines = entries
      .map((entry) => `• ${entry.emote ? displayEmoji(guild, entry.emote) : ""}**${entry.label}**`)
      .join("\n");
    body.push(
      `**Role options (${entries.length}/${roleLimitFor(data.roleLayout)}):** ${roleLayoutLabel(
        data.roleLayout
      )} · ${roleBehaviorLabel(data.roleBehavior)}\n${lines}`
    );
  }
  return accentCard({
    accent: data.accent || EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // LIVE EMBED PREVIEW",
    heading: data.heading || "Untitled embed",
    body,
    media: data.images,
    links: data.buttons.map((item) => ({ label: item.label, url: item.url, emoji: item.emoji || undefined })),
    rows: buildRolePreviewRows(data, guild),
    footer: "SYSTEM 128 // live preview · editor expires after 15 minutes",
    compact: true,
  });
}

function buildControlsCard(session, guild) {
  const data = session.data;
  const destination = data.channelId
    ? guild.channels.cache.get(data.channelId)?.toString() || `<#${data.channelId}>`
    : "not chosen yet";
  const roleSummary = (data.roles || []).length
    ? `${data.roles.length}/${roleLimitFor(data.roleLayout)} (${roleLayoutLabel(data.roleLayout)} · ${roleBehaviorLabel(data.roleBehavior)})`
    : "none";
  const status = [
    `**Embed controls** · **Destination:** ${destination} · **Accent:** \`${data.accent}\` · **Text:** ${totalText(data)}/${MAX_TEXT_CHARS}`,
    `**Images:** ${data.images.length}/10 · **Link buttons:** ${data.buttons.length}/5 · **Role options:** ${roleSummary}`,
    "-# SYSTEM 128 theme is applied automatically — set the main text with **Content**, then attach roles if needed.",
  ];
  if (data.mode === "edit") {
    status.splice(1, 0, `-# Editing /embed post \`${data.messageId}\` (channel cannot be moved).`);
  }
  if ((data.roles || []).length > 0) {
    const { issues } = validatePanelEntries(guild, buildRoleEntries(data));
    if (issues.length > 0) {
      status.push(
        `**Role warnings:** ${issues
          .slice(0, 3)
          .map((item) => `${item.label} (${item.issue})`)
          .join("; ")}`.slice(0, 500)
      );
    }
  }
  if (data.error) status.push(`**Error:** ${data.error}`);
  if (data.notice) status.push(`**Sent:** ${data.notice}`);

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

function inputWithValue(builder, value) {
  const text = String(value ?? "");
  if (text.length > 0) builder.setValue(text);
  return builder;
}

function buildContentModal(session) {
  const data = session.data;
  return new ModalBuilder()
    .setCustomId(`eb:contentmodal:${session.id}`)
    .setTitle("Embed content")
    .addComponents(
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("heading")
            .setLabel("Heading")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(256)
            .setRequired(false),
          String(data.heading || "").slice(0, 256)
        )
      ),
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("body")
            .setLabel("Body")
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(4000)
            .setRequired(false),
          String(data.body || "").slice(0, 4000)
        )
      ),
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("footer")
            .setLabel("Footer")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(1024)
            .setRequired(false),
          String(data.footer || "").slice(0, 1024)
        )
      )
    );
}

function buildHexModal(session) {
  return new ModalBuilder()
    .setCustomId(`eb:hexmodal:${session.id}`)
    .setTitle("Custom accent colour")
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("hex")
          .setLabel("Hex colour (e.g. #068ADD)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(7)
          .setRequired(true)
          .setValue(String(session.data.accent || EMBED_COLORS.BOT_EMBED).slice(0, 7))
      )
    );
}

function buildImagesModal(session) {
  return new ModalBuilder()
    .setCustomId(`eb:imagesmodal:${session.id}`)
    .setTitle("Embed images / videos")
    .addComponents(
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("urls")
            .setLabel("Image/video URLs (one per line)")
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(4000)
            .setRequired(false),
          (session.data.images || []).join("\n").slice(0, 4000)
        )
      )
    );
}

function buildAddButtonModal(session) {
  return new ModalBuilder()
    .setCustomId(`eb:addbtnmodal:${session.id}`)
    .setTitle("Add link button")
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("label")
          .setLabel("Label")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(80)
          .setRequired(true)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("url")
          .setLabel("https URL")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(500)
          .setRequired(true)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("emoji")
          .setLabel("Emoji (optional)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(100)
          .setRequired(false)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("style")
          .setLabel("Style (optional)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(20)
          .setRequired(false)
      )
    );
}

function buildRoleEditModal(session, entry, guild) {
  const data = session.data;
  const index = (data.roles || []).findIndex((item) => item.role_id === entry.role_id);
  const current = effectiveRoleEmote(data, entry, Math.max(index, 0));
  const role = guild.roles.cache.get(entry.role_id);
  return new ModalBuilder()
    .setCustomId(`eb:roleeditmodal:${session.id}:${entry.role_id}`)
    .setTitle("Edit role option")
    .addComponents(
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("label")
            .setLabel("Label")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(80)
            .setRequired(false),
          String(entry.label || role?.name || "").slice(0, 80)
        )
      ),
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("emoji")
            .setLabel(data.roleLayout === "REACTION" ? "Reaction emoji (blank = default)" : "Emoji (optional)")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(100)
            .setRequired(false),
          roleEmoteInputValue(guild, current).slice(0, 100)
        )
      ),
      new ActionRowBuilder().addComponents(
        inputWithValue(
          new TextInputBuilder()
            .setCustomId("description")
            .setLabel("Description (dropdown, optional)")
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

function applyContentModal(interaction, session) {
  const data = session.data;
  const heading = interaction.fields.getTextInputValue("heading").trim();
  const body = interaction.fields.getTextInputValue("body");
  const footer = interaction.fields.getTextInputValue("footer").trim();
  const next = { ...data, heading, body, footer };
  if (totalText(next) > MAX_TEXT_CHARS) {
    data.error = `Total embed text must be ${MAX_TEXT_CHARS} characters or less (currently ${totalText(next)}).`;
    return;
  }
  data.heading = heading.slice(0, 256);
  data.body = body.slice(0, 4000);
  data.footer = footer.slice(0, 1024);
  clearMessages(data);
}

function applyImagesModal(interaction, session) {
  const data = session.data;
  const raw = interaction.fields.getTextInputValue("urls");
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 10) {
    data.error = "You can add up to 10 image/video URLs.";
    return;
  }
  for (const line of lines) {
    const url = parseHttpsUrl(line);
    if (!url) {
      data.error = `Invalid URL (https only): ${line.slice(0, 80)}`;
      return;
    }
    if (!IMAGE_EXTENSIONS.test(url.pathname)) {
      data.error = `URL must point directly to png/jpg/jpeg/gif/webp/avif/mp4/webm/mov: ${line.slice(0, 80)}`;
      return;
    }
  }
  data.images = lines;
  clearMessages(data);
}

function applyAddButtonModal(interaction, session, guild) {
  const data = session.data;
  if ((data.buttons || []).length >= 5) {
    data.error = "You can add at most 5 link buttons.";
    return;
  }
  const label = interaction.fields.getTextInputValue("label").trim();
  if (!label) {
    data.error = "Button label is required.";
    return;
  }
  const url = parseHttpsUrl(interaction.fields.getTextInputValue("url"));
  if (!url) {
    data.error = "Button URL must be a valid https URL.";
    return;
  }
  const emojiResult = parseEmojiInput(interaction.fields.getTextInputValue("emoji"), guild);
  if (emojiResult.error) {
    data.error = emojiResult.error;
    return;
  }
  const style = interaction.fields.getTextInputValue("style").trim().toLowerCase();
  if (style && !BUTTON_STYLES.includes(style)) {
    data.error = "Button style must be primary, secondary, success or danger.";
    return;
  }
  const next = {
    ...data,
    buttons: [...data.buttons, { label: label.slice(0, 80), url: url.toString(), emoji: emojiResult.emoji, style }],
  };
  if (totalText(next) > MAX_TEXT_CHARS) {
    data.error = `Total embed text must be ${MAX_TEXT_CHARS} characters or less.`;
    return;
  }
  data.buttons = next.buttons;
  clearMessages(data);
}

function applyRoleEditModal(interaction, session, roleId, guild) {
  const data = session.data;
  const roles = data.roles || [];
  const index = roles.findIndex((entry) => entry.role_id === roleId);
  if (index === -1) {
    data.error = "That role is no longer attached to this embed.";
    return;
  }
  const parsed = parseRoleEmojiInput(interaction.fields.getTextInputValue("emoji"), guild);
  if (parsed.error) {
    data.error = parsed.error;
    return;
  }
  const style = interaction.fields.getTextInputValue("style").trim().toLowerCase();
  if (style && !BUTTON_STYLES.includes(style)) {
    data.error = "Button style must be primary, secondary, success or danger.";
    return;
  }
  const entry = roles[index];
  const role = guild.roles.cache.get(roleId);
  const label = interaction.fields.getTextInputValue("label").trim();
  const nextLabel = (label || entry.label || role?.name || "Role").slice(0, 80);
  if (data.roleLayout === "REACTION") {
    const nextEmote = parsed.emote || defaultReactionEmoji(index);
    const conflict = roles.find((other, otherIndex) => {
      if (otherIndex === index) return false;
      return effectiveRoleEmote(data, other, otherIndex) === nextEmote;
    });
    if (conflict) {
      const conflictLabel = conflict.label || guild.roles.cache.get(conflict.role_id)?.name || "another role";
      const emojiText = displayEmoji(guild, nextEmote).trim() || nextEmote;
      data.error = `${emojiText} is already used by **${conflictLabel}** — pick a unique reaction.`.slice(0, 500);
      return;
    }
  }
  const nextEntry = {
    ...entry,
    label: nextLabel,
    emote: parsed.emote,
    description: interaction.fields.getTextInputValue("description").trim().slice(0, 100),
    style,
  };
  const nextRoles = roles.map((item, itemIndex) => (itemIndex === index ? nextEntry : item));
  if (totalText({ ...data, roles: nextRoles }) > MAX_TEXT_CHARS) {
    data.error = `Total embed text must be ${MAX_TEXT_CHARS} characters or less.`;
    return;
  }
  data.roles = nextRoles;
  clearMessages(data);
  data.notice = `Updated role option **${nextLabel}**.`;
}

async function applyRoleSelect(interaction, session, guild) {
  const data = session.data;
  const limit = roleLimitFor(data.roleLayout);
  const existing = new Set((data.roles || []).map((entry) => entry.role_id));
  const skipped = [];
  let added = 0;

  for (const roleId of (interaction.values || []).slice(0, 25)) {
    if (existing.has(roleId)) continue;
    if ((data.roles || []).length >= limit) {
      data.error = `${roleLayoutLabel(data.roleLayout)} supports at most ${limit} role(s) in an embed.`;
      break;
    }
    const { role, error: issue } = await resolveRoleForPanel(guild, roleId);
    if (!role) {
      skipped.push(issue || `\`${roleId}\``);
      continue;
    }
    const nextRoles = [
      ...(data.roles || []),
      {
        role_id: role.id,
        label: role.name.slice(0, 80),
        emote: "",
        style: "secondary",
        description: "",
      },
    ];
    if (totalText({ ...data, roles: nextRoles }) > MAX_TEXT_CHARS) {
      skipped.push(`${role.toString()}: embed text limit reached`);
      continue;
    }
    data.roles = nextRoles;
    existing.add(roleId);
    added += 1;
  }

  clearMessages(data);
  if (skipped.length) data.error = `Skipped role(s): ${skipped.slice(0, 3).join("; ")}`.slice(0, 500);
  else if (added > 0) data.notice = `Attached ${added} role option(s).`;
}

function hasContent(data) {
  return Boolean(
    data.heading ||
      data.body ||
      data.footer ||
      (data.images || []).length > 0 ||
      (data.buttons || []).length > 0 ||
      (data.roles || []).length > 0
  );
}

function validateRoleEntriesForSend(data, guild) {
  const roleEntries = buildRoleEntries(data);
  if (roleEntries.length > 0) {
    const limit = roleLimitFor(data.roleLayout);
    if (roleEntries.length > limit) {
      return { roleEntries: null, error: `${roleLayoutLabel(data.roleLayout)} supports at most ${limit} role(s).` };
    }
    if (data.roleLayout === "REACTION") {
      const seen = new Map();
      for (const entry of roleEntries) {
        if (!entry.emote) continue;
        if (seen.has(entry.emote)) {
          return {
            roleEntries: null,
            error: `Reaction roles need a unique emoji per role — **${entry.label}** duplicates **${seen.get(entry.emote)}**.`,
          };
        }
        seen.set(entry.emote, entry.label);
      }
    }
    const { issues } = validatePanelEntries(guild, roleEntries);
    if (issues.length > 0) {
      return {
        roleEntries: null,
        error: `Fix or remove these roles first: ${issues
          .slice(0, 3)
          .map((item) => `${item.label} (${item.issue})`)
          .join("; ")}`.slice(0, 500),
      };
    }
  }
  return { roleEntries, error: null };
}

async function enableReactionRoles(guild) {
  const settings = await getSettings(guild);
  if (!settings.reaction_roles) settings.reaction_roles = { enabled: true };
  else settings.reaction_roles.enabled = true;
  await settings.save();
}

async function saveEditedEmbed(session, guild, client) {
  const data = session.data;
  const fail = (message) => {
    data.error = message;
    data.notice = null;
  };
  if (!hasContent(data)) return fail("Add some content before saving.");
  if (totalText(data) > MAX_TEXT_CHARS) {
    return fail(`Total embed text must be ${MAX_TEXT_CHARS} characters or less.`);
  }
  const record = await getEmbedRecord(data.messageId);
  if (!record || record.guild_id !== guild.id) {
    return fail("This post was not created by /embed, so it can't be edited here.");
  }
  data.channelId = record.channel_id;
  const channel =
    guild.channels.cache.get(record.channel_id) || (await guild.channels.fetch(record.channel_id).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    await deleteEmbedRecord(data.messageId).catch(() => {});
    await deletePanel(data.messageId).catch(() => {});
    return fail("The channel for this embed no longer exists — stale records were cleaned up.");
  }
  const message = await channel.messages.fetch(data.messageId).catch(() => null);
  if (!message) {
    await deleteEmbedRecord(data.messageId).catch(() => {});
    await deletePanel(data.messageId).catch(() => {});
    return fail("That /embed message was deleted — its stale role panel data was cleaned up.");
  }
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  const needed = ["ViewChannel", "SendMessages"];
  if ((data.roles || []).length > 0 && data.roleLayout === "REACTION") {
    needed.push("AddReactions", "ReadMessageHistory", "ManageMessages");
  }
  if (!perms || !perms.has(needed)) {
    return fail(`I need these permissions in ${channel.toString()}: ${needed.join(", ")}.`);
  }
  const { roleEntries, error: roleError } = validateRoleEntriesForSend(data, guild);
  if (roleError) return fail(roleError);

  const existingPanel = await getPanelByMessage(message.id);
  const recordData = { ...data, roles: roleEntries };
  try {
    if (roleEntries.length === 0) {
      const card = buildEmbedCard(data, client, guild, null);
      await editV2(message, [card]);
      if (existingPanel) await deletePanel(message.id).catch(() => {});
      if (
        (existingPanel?.mode === "REACTION" || message.reactions.cache.size > 0) &&
        me?.permissions.has("ManageMessages")
      ) {
        await message.reactions.removeAll().catch(() => {});
      }
      await saveEmbedRecord({ guildId: guild.id, channelId: channel.id, messageId: message.id, data: recordData });
      data.roles = roleEntries;
      data.error = null;
      data.notice = `saved changes in ${channel.toString()} — ${message.url}`;
      return;
    }

    await enableReactionRoles(guild);
    const created = await createPanel({
      guildId: guild.id,
      channelId: channel.id,
      messageId: message.id,
      mode: data.roleLayout,
      behavior: data.roleBehavior,
      title: (data.heading || "Role Panel").slice(0, 256),
      description: (data.body || "").slice(0, 1000),
      color: data.accent,
    });
    const panel = await setPanelRoles(created.message_id, roleEntries);
    const finalCard = buildEmbedCard(data, client, guild, message.id);
    await editV2(message, [finalCard]);
    if (data.roleLayout === "REACTION") {
      const fresh = await channel.messages.fetch(message.id).catch(() => message);
      if (fresh) await ensurePanelReactions(fresh, panel, guild);
    } else if (existingPanel?.mode === "REACTION" && me?.permissions.has("ManageMessages")) {
      await message.reactions.removeAll().catch(() => {});
    }
    await saveEmbedRecord({ guildId: guild.id, channelId: channel.id, messageId: message.id, data: recordData });
    data.roles = roleEntries;
    data.error = null;
    data.notice = `saved changes in ${channel.toString()} — ${message.url} (with ${roleEntries.length} role option(s))`;
  } catch (ex) {
    error("embedBuilder edit", ex);
    fail("Failed to update the embed. Check my permissions and try again.");
  }
}

async function sendEmbed(session, guild, client) {
  const data = session.data;
  if (data.mode === "edit" && data.messageId) return saveEditedEmbed(session, guild, client);

  if (!hasContent(data)) {
    data.error = "Add some content before sending.";
    data.notice = null;
    return;
  }
  if (totalText(data) > MAX_TEXT_CHARS) {
    data.error = `Total embed text must be ${MAX_TEXT_CHARS} characters or less.`;
    data.notice = null;
    return;
  }
  if (!data.channelId) {
    data.error = "Choose a destination channel first.";
    data.notice = null;
    return;
  }
  const channel =
    guild.channels.cache.get(data.channelId) || (await guild.channels.fetch(data.channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    data.error = "Choose a valid destination channel first.";
    data.notice = null;
    return;
  }
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  const needed = ["ViewChannel", "SendMessages"];
  if ((data.roles || []).length > 0 && data.roleLayout === "REACTION") {
    needed.push("AddReactions", "ReadMessageHistory", "ManageMessages");
  }
  if (!perms || !perms.has(needed)) {
    data.error = `I need these permissions in ${channel.toString()}: ${needed.join(", ")}.`;
    data.notice = null;
    return;
  }

  const { roleEntries, error: roleError } = validateRoleEntriesForSend(data, guild);
  if (roleError) {
    data.error = roleError;
    data.notice = null;
    return;
  }

  let sent = null;
  try {
    const recordData = { ...data, roles: roleEntries };
    if (roleEntries.length === 0) {
      const card = buildEmbedCard(data, client, guild, null);
      sent = await sendV2(channel, [card]);
      await saveEmbedRecord({ guildId: guild.id, channelId: channel.id, messageId: sent.id, data: recordData });
      data.sentCount += 1;
      data.error = null;
      data.notice = `posted in ${channel.toString()} — ${sent.url}`;
      return;
    }

    await enableReactionRoles(guild);
    const baseCard = buildEmbedCard(data, client, guild, null);
    sent = await sendV2(channel, [baseCard]);
    const created = await createPanel({
      guildId: guild.id,
      channelId: channel.id,
      messageId: sent.id,
      mode: data.roleLayout,
      behavior: data.roleBehavior,
      title: (data.heading || "Role Panel").slice(0, 256),
      description: (data.body || "").slice(0, 1000),
      color: data.accent,
    });
    const panel = await setPanelRoles(created.message_id, roleEntries);
    const finalCard = buildEmbedCard(data, client, guild, sent.id);
    await editV2(sent, [finalCard]);
    if (data.roleLayout === "REACTION") {
      const message = await channel.messages.fetch(sent.id).catch(() => null);
      if (message) await ensurePanelReactions(message, panel, guild);
    }
    await saveEmbedRecord({ guildId: guild.id, channelId: channel.id, messageId: sent.id, data: recordData });
    data.sentCount += 1;
    data.error = null;
    data.notice = `posted in ${channel.toString()} — ${sent.url} (with ${roleEntries.length} role option(s))`;
  } catch (ex) {
    error("embedBuilder send", ex);
    if (sent) {
      await deletePanel(sent.id).catch(() => {});
      await deleteEmbedRecord(sent.id).catch(() => {});
      await sent.delete().catch(() => {});
    }
    data.error = "Failed to send the embed. Check my permissions and try again.";
    data.notice = null;
  }
}

async function fetchEmbedMessage(guild, record) {
  const channel =
    guild.channels.cache.get(record.channel_id) || (await guild.channels.fetch(record.channel_id).catch(() => null));
  if (!channel?.isTextBased?.()) return null;
  const message = await channel.messages.fetch(record.message_id).catch(() => null);
  return message ? { channel, message } : null;
}

async function openEditor(interaction, channel) {
  const session = createSession({
    type: "eb",
    guildId: interaction.guildId,
    userId: interaction.user.id,
    data: createDraft(channel?.id || null),
  });
  return updateEditor(interaction, buildEditorCards(session, interaction.guild));
}

async function openEditEditor(interaction, record) {
  const existing = await fetchEmbedMessage(interaction.guild, record);
  if (!existing) {
    await deleteEmbedRecord(record.message_id).catch(() => {});
    await deletePanel(record.message_id).catch(() => {});
    const message = "That /embed message was deleted — stale records were cleaned up.";
    if (interaction.isMessageComponent()) return respondEphemeral(interaction, message);
    return interaction.editReply(message);
  }
  const session = createSession({
    type: "eb",
    guildId: interaction.guildId,
    userId: interaction.user.id,
    data: draftFromRecord(record),
  });
  return updateEditor(interaction, buildEditorCards(session, interaction.guild));
}

function buildEmbedSelectorCard(records, guild) {
  const options = records.slice(0, 25).map((record) => {
    const channel = guild.channels.cache.get(record.channel_id);
    const heading = record.heading || record.body || "Untitled embed";
    return {
      label: String(heading).slice(0, 100),
      value: record.message_id,
      description: `${channel ? `#${channel.name}` : record.channel_id} · ${(record.roles || []).length} role(s) · ${record.role_layout || "BUTTON"}`.slice(
        0,
        100
      ),
    };
  });
  const row = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("eb:selectembed")
      .setPlaceholder("Choose a /embed post to edit...")
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(options)
  );
  return accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // EMBED EDITOR",
    heading: "Edit a /embed post",
    body: "Select an existing embed created by `/embed` to edit its content, style, images, buttons and role options.",
    rows: [row],
    footer: "SYSTEM 128 // embed editor",
  });
}

async function openEmbedEditorById(interaction, messageId) {
  const record = await getEmbedRecord(messageId);
  if (!record || record.guild_id !== interaction.guildId) {
    return interaction.editReply("That message was not created by `/embed`, so it can't be edited here.");
  }
  return openEditEditor(interaction, record);
}

async function openEditPicker(interaction) {
  const records = await listEmbedRecords(interaction.guildId);
  if (records.length === 0) {
    return interaction.editReply("No embeds created by `/embed` were found in this server. Use `/embed` to create one.");
  }
  const card = buildEmbedSelectorCard(records, interaction.guild);
  return updateEditor(interaction, [card]);
}

/**
 * Handle embed builder interactions
 * @param {import("discord.js").Interaction} interaction
 */
async function handleInteraction(interaction) {
  let session = null;
  try {
    if (!interaction.inGuild()) return;
    const parts = interaction.customId.split(":");
    const action = parts[1];
    const sid = parts[2];
    if (action === "selectembed") {
      if (!interaction.isStringSelectMenu()) return;
      await interaction.deferUpdate().catch(() => {});
      const record = await getEmbedRecord(interaction.values[0]);
      if (!record || record.guild_id !== interaction.guildId) {
        return respondEphemeral(interaction, "That /embed post no longer exists.");
      }
      return openEditEditor(interaction, record);
    }
    const owned = getOwnedSession(interaction, sid, "eb");
    if (!owned.session) return respondEphemeral(interaction, owned.error);
    session = owned.session;
    const guild = interaction.guild;
    const data = session.data;

    if (interaction.isButton()) {
      if (action === "content") return interaction.showModal(buildContentModal(session));
      if (action === "style") return interaction.showModal(buildHexModal(session));
      if (action === "images") return interaction.showModal(buildImagesModal(session));
      if (action === "buttons") {
        if ((data.buttons || []).length >= 5) {
          data.error = "You can add at most 5 link buttons. Remove one first.";
          data.notice = null;
          return updateEditor(interaction, buildEditorCards(session, guild));
        }
        return interaction.showModal(buildAddButtonModal(session));
      }
      if (action === "send") {
        await interaction.deferUpdate().catch(() => {});
        await sendEmbed(session, guild, interaction.client);
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      if (action === "close") {
        deleteSession(session.id);
        return deleteEditor(interaction);
      }
      return;
    }

    if (interaction.isModalSubmit()) {
      if (action === "contentmodal") applyContentModal(interaction, session);
      else if (action === "hexmodal") {
        const hex = interaction.fields.getTextInputValue("hex").trim();
        if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
          data.error = "Accent must be a 6-digit hex colour like `#068ADD`.";
        } else {
          data.accent = hex;
          clearMessages(data);
        }
      } else if (action === "imagesmodal") applyImagesModal(interaction, session);
      else if (action === "addbtnmodal") applyAddButtonModal(interaction, session, guild);
      else if (action === "roleeditmodal") applyRoleEditModal(interaction, session, parts[3], guild);
      else return;
      return updateEditor(interaction, buildEditorCards(session, guild));
    }

    if (interaction.isChannelSelectMenu()) {
      if (action !== "channel") return;
      if (data.mode === "edit") {
        data.error = "Moving an existing /embed post is not supported; create a new embed instead.";
        data.notice = null;
      } else {
        data.channelId = interaction.values[0];
        clearMessages(data);
        data.notice = `Destination set to ${
          guild.channels.cache.get(data.channelId)?.toString() || `<#${data.channelId}>`
        }.`;
      }
      return updateEditor(interaction, buildEditorCards(session, guild));
    }

    if (interaction.isRoleSelectMenu()) {
      if (action !== "roles") return;
      await applyRoleSelect(interaction, session, guild);
      return updateEditor(interaction, buildEditorCards(session, guild));
    }

    if (interaction.isStringSelectMenu()) {
      if (action === "accent") {
        data.accent = interaction.values[0];
        clearMessages(data);
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      if (action === "removebtn") {
        const index = Number.parseInt(interaction.values[0], 10);
        if (!Number.isInteger(index) || index < 0 || index >= data.buttons.length) return;
        data.buttons.splice(index, 1);
        clearMessages(data);
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      if (action === "rolelayout") {
        const layout = interaction.values[0];
        if (!ROLE_LAYOUTS.some((option) => option.value === layout)) return;
        const limit = roleLimitFor(layout);
        if ((data.roles || []).length > limit) {
          data.error = `${roleLayoutLabel(layout)} supports at most ${limit} role(s) — remove some roles first.`;
          data.notice = null;
        } else {
          data.roleLayout = layout;
          clearMessages(data);
          data.notice = `Role layout set to ${roleLayoutLabel(layout)}.`;
        }
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      if (action === "rolebehavior") {
        const behavior = interaction.values[0];
        if (!ROLE_BEHAVIORS.some((option) => option.value === behavior)) return;
        data.roleBehavior = behavior;
        clearMessages(data);
        data.notice = `Role behaviour set to ${roleBehaviorLabel(behavior)}.`;
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
      if (action === "roleedit") {
        const roleId = interaction.values[0];
        const entry = (data.roles || []).find((item) => item.role_id === roleId);
        if (!entry) return;
        return interaction.showModal(buildRoleEditModal(session, entry, guild));
      }
      if (action === "removerole") {
        const roleId = interaction.values[0];
        const before = (data.roles || []).length;
        data.roles = (data.roles || []).filter((entry) => entry.role_id !== roleId);
        clearMessages(data);
        if (data.roles.length < before) data.notice = "Role option removed from the embed.";
        return updateEditor(interaction, buildEditorCards(session, guild));
      }
    }
  } catch (ex) {
    error("embedBuilder", ex);
    if (session && (interaction.deferred || interaction.replied)) {
      session.data.error = "Something went wrong while updating the embed editor.";
      try {
        return await updateEditor(interaction, buildEditorCards(session, interaction.guild));
      } catch {
        // fall through
      }
    }
    await respondEphemeral(interaction, "Something went wrong while updating the embed editor.");
  }
}

module.exports = {
  handleInteraction,
  openEditor,
  openEditPicker,
  openEmbedEditorById,
};
