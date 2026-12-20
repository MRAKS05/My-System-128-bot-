const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  parseEmoji,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { ACCENT_PRESETS, MAX_TEXT_CHARS, accentCard, sendV2 } = require("@helpers/Cards");
const {
  createSession,
  getOwnedSession,
  deleteSession,
  respondEphemeral,
  updateEditor,
  deleteEditor,
} = require("@helpers/BuilderSession");
const { error } = require("@helpers/Logger");

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|mp4|webm|mov)$/i;
const BUTTON_STYLES = ["primary", "secondary", "success", "danger"];

function createDraft(channelId = null) {
  return {
    channelId: channelId || null,
    accent: "#5865F2",
    heading: "",
    body: "",
    footer: "",
    images: [],
    buttons: [],
    error: null,
    notice: null,
    sentCount: 0,
  };
}

function totalText(data) {
  const buttonText = (data.buttons || []).reduce((sum, item) => sum + String(item.label || "").length, 0);
  return (
    String(data.heading || "").length +
    String(data.body || "").length +
    String(data.footer || "").length +
    buttonText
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

function buildEmbedCard(data) {
  return accentCard({
    accent: data.accent || EMBED_COLORS.BOT_EMBED,
    heading: data.heading || undefined,
    body: data.body || undefined,
    media: data.images,
    links: (data.buttons || []).map((item) => ({ label: item.label, url: item.url, emoji: item.emoji || undefined })),
    footer: data.footer || undefined,
  });
}

function buildControls(session, guild) {
  const sid = session.id;
  const data = session.data;
  const rows = [];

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

  const channelMenu = new ChannelSelectMenuBuilder()
    .setCustomId(`eb:channel:${sid}`)
    .setPlaceholder(
      data.channelId
        ? `Destination: #${guild.channels.cache.get(data.channelId)?.name || data.channelId}`
        : "Choose a destination channel..."
    )
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setMinValues(1)
    .setMaxValues(1);
  if (data.channelId && guild.channels.cache.has(data.channelId)) channelMenu.addDefaultChannels(data.channelId);
  rows.push(new ActionRowBuilder().addComponents(channelMenu));

  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`eb:send:${sid}`).setLabel("Send").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`eb:close:${sid}`).setLabel("Close").setStyle(ButtonStyle.Danger)
    )
  );

  return rows;
}

function buildPreviewCard(session) {
  const data = session.data;
  return accentCard({
    accent: data.accent || EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // LIVE EMBED PREVIEW",
    heading: data.heading || "Untitled embed",
    body: data.body || "_No body yet — use **Content** to add a heading, body and footer._",
    media: data.images,
    links: data.buttons.map((item) => ({ label: item.label, url: item.url, emoji: item.emoji || undefined })),
    footer: data.footer || "SYSTEM 128 // live preview · editor expires after 15 minutes",
  });
}

function buildControlsCard(session, guild) {
  const data = session.data;
  const destination = data.channelId
    ? guild.channels.cache.get(data.channelId)?.toString() || `<#${data.channelId}>`
    : "not chosen yet";
  const status = [
    `**Embed controls** · **Destination:** ${destination} · **Accent:** \`${data.accent}\` · **Text:** ${totalText(data)}/${MAX_TEXT_CHARS}`,
    `**Images:** ${data.images.length}/10 · **Link buttons:** ${data.buttons.length}/5`,
  ];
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
  return [buildPreviewCard(session), buildControlsCard(session, guild)];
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
          .setLabel("Hex colour (e.g. #5865F2)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(7)
          .setRequired(true)
          .setValue(String(session.data.accent || "#5865F2").slice(0, 7))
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
            .setLabel("One https URL per line (up to 10, blank to clear)")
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
          .setLabel("Style (optional: primary/secondary/success/danger)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(20)
          .setRequired(false)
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

function hasContent(data) {
  return Boolean(
    data.heading || data.body || data.footer || (data.images || []).length > 0 || (data.buttons || []).length > 0
  );
}

async function sendEmbed(session, guild) {
  const data = session.data;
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
  if (!perms || !perms.has(["ViewChannel", "SendMessages"])) {
    data.error = `I need View Channel and Send Messages in ${channel.toString()}.`;
    data.notice = null;
    return;
  }
  try {
    const card = buildEmbedCard(data);
    const sent = await sendV2(channel, [card]);
    data.sentCount += 1;
    data.error = null;
    data.notice = `posted in ${channel.toString()} — ${sent.url}`;
  } catch (ex) {
    error("embedBuilder send", ex);
    data.error = "Failed to send the embed. Check my permissions in that channel.";
    data.notice = null;
  }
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
        await sendEmbed(session, guild);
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
          data.error = "Accent must be a 6-digit hex colour like `#5865F2`.";
        } else {
          data.accent = hex;
          clearMessages(data);
        }
      } else if (action === "imagesmodal") applyImagesModal(interaction, session);
      else if (action === "addbtnmodal") applyAddButtonModal(interaction, session, guild);
      else return;
      return updateEditor(interaction, buildEditorCards(session, guild));
    }

    if (interaction.isChannelSelectMenu()) {
      if (action !== "channel") return;
      data.channelId = interaction.values[0];
      clearMessages(data);
      data.notice = `Destination set to ${guild.channels.cache.get(data.channelId)?.toString() || `<#${data.channelId}>`}.`;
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
};
