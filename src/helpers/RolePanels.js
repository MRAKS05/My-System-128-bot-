const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { error } = require("@helpers/Logger");
const { accentCard, buildV2Payload, editV2 } = require("@helpers/Cards");
const { validatePanelEntries } = require("@helpers/RolePanelRules");

const BUTTON_STYLES = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
};

function resolveButtonStyle(style) {
  return BUTTON_STYLES[String(style || "").toLowerCase()] ?? ButtonStyle.Secondary;
}

/**
 * Convert a stored emote (custom emoji id or unicode char) into a component emoji
 * @param {string} emote
 */
function parseStoredEmoji(emote) {
  if (!emote) return undefined;
  if (/^\d{15,21}$/.test(emote)) return { id: emote };
  return emote;
}

/**
 * Display a stored emote as text inside markdown
 * @param {import("discord.js").Guild} guild
 * @param {string} emote
 */
function displayEmoji(guild, emote) {
  if (!emote) return "";
  if (/^\d{15,21}$/.test(emote)) {
    const emoji = guild?.emojis?.cache?.get(emote);
    return emoji ? `${emoji} ` : "";
  }
  return `${emote} `;
}

/**
 * Resolve a stored emote into something message.react accepts
 * @param {import("discord.js").Guild} guild
 * @param {string} emote
 */
function resolveReactionEmoji(guild, emote) {
  if (!emote) return null;
  if (/^\d{15,21}$/.test(emote)) {
    const emoji = guild?.emojis?.cache?.get(emote);
    return emoji ? emoji.toString() : null;
  }
  return emote;
}

function safeEntries(guild, panel) {
  const entries = (Array.isArray(panel?.roles) ? panel.roles : []).filter((entry) => entry.role_id);
  const { valid, issues } = validatePanelEntries(guild, entries);
  return { entries: valid.map((item) => item.entry), issues };
}

function roleLabel(entry, role) {
  return String(entry.label || role?.name || "Role").slice(0, 80);
}

function buildRoleRows(panel, guild, entries, { disabled = false } = {}) {
  const rows = [];
  if (!entries.length) return rows;

  if (panel.mode === "BUTTON") {
    const limited = entries.slice(0, 25);
    for (let i = 0; i < limited.length; i += 5) {
      const chunk = limited.slice(i, i + 5);
      const row = new ActionRowBuilder().addComponents(
        chunk.map((entry, offset) => {
          const role = guild?.roles.cache.get(entry.role_id);
          const button = new ButtonBuilder()
            .setCustomId(
              disabled
                ? `rpb:preview:btn:${i + offset}:${entry.role_id}`
                : `rr:btn:${panel.message_id}:${entry.role_id}`
            )
            .setLabel(roleLabel(entry, role))
            .setStyle(resolveButtonStyle(entry.style));
          const emoji = parseStoredEmoji(entry.emote);
          if (emoji) button.setEmoji(emoji);
          if (disabled || !role) button.setDisabled(true);
          return button;
        })
      );
      rows.push(row);
    }
  } else if (panel.mode === "SELECT") {
    const limited = entries.slice(0, 25);
    const maxValues = panel.behavior === "UNIQUE" ? 1 : Math.max(1, Math.min(limited.length, 25));
    const menu = new StringSelectMenuBuilder()
      .setCustomId(disabled ? "rpb:preview:select" : `rr:select:${panel.message_id}`)
      .setPlaceholder("Select your roles")
      .setMinValues(0)
      .setMaxValues(maxValues)
      .addOptions(
        limited.map((entry) => {
          const role = guild?.roles.cache.get(entry.role_id);
          const option = {
            label: String(roleLabel(entry, role)).slice(0, 100),
            value: entry.role_id,
          };
          if (entry.description) option.description = String(entry.description).slice(0, 100);
          const emoji = parseStoredEmoji(entry.emote);
          if (emoji) option.emoji = emoji;
          return option;
        })
      );
    if (disabled) menu.setDisabled(true);
    rows.push(new ActionRowBuilder().addComponents(menu));
  }

  return rows;
}

function buildLegacyPanelEmbed(panel, guild) {
  const embed = new EmbedBuilder()
    .setColor(panel.color || EMBED_COLORS.BOT_EMBED)
    .setAuthor({
      name: "SYSTEM 128 // ROLE PANEL",
      iconURL: guild?.iconURL() ?? undefined,
    });

  if (panel.title) embed.setTitle(String(panel.title).slice(0, 256));
  if (panel.description) embed.setDescription(String(panel.description).slice(0, 4096));

  const { entries } = safeEntries(guild, panel);
  if (entries.length > 0) {
    const lines = entries.slice(0, 25).map((entry) => {
      const role = guild?.roles.cache.get(entry.role_id);
      const roleText = role ? role.toString() : `<@&${entry.role_id}>`;
      const emojiText = displayEmoji(guild, entry.emote);
      const label = entry.label ? `**${entry.label}**` : role ? `**${role.name}**` : "**role**";
      return `• ${emojiText}${label} — ${roleText}`;
    });
    embed.addFields({ name: "Available Roles", value: lines.join("\n").slice(0, 1024) });
  } else {
    embed.addFields({ name: "Available Roles", value: "No roles configured yet." });
  }

  embed.setFooter({ text: "SYSTEM 128 // click or react to toggle your roles" });
  return embed;
}

function behaviorLabel(behavior) {
  switch (behavior) {
    case "UNIQUE":
      return "One choice at a time";
    case "ADD":
      return "Add only";
    case "REMOVE":
      return "Remove only";
    default:
      return "Pick any";
  }
}

/**
 * Build the Components V2 role panel card
 * @param {object} panel
 * @param {import("discord.js").Guild} guild
 * @param {object} [options]
 * @param {boolean} [options.disabled]
 */
function buildPanelCard(panel, guild, { disabled = false } = {}) {
  const { entries, issues } = safeEntries(guild, panel);
  const body = [];
  if (panel.description) body.push(String(panel.description));
  if (entries.length > 0) {
    const lines = entries.slice(0, 25).map((entry) => {
      const role = guild?.roles.cache.get(entry.role_id);
      const roleText = role ? role.toString() : `<@&${entry.role_id}>`;
      return `• ${displayEmoji(guild, entry.emote)}**${roleLabel(entry, role)}** — ${roleText}`;
    });
    body.push(lines.join("\n"));
  } else {
    body.push("No roles configured yet.");
  }

  const modeHint =
    panel.mode === "REACTION"
      ? "React with the matching emoji to claim or remove a role."
      : "Use the controls below to pick your roles.";
  body.push(`-# ${behaviorLabel(panel.behavior)} · ${modeHint}`);
  if (issues.length > 0) body.push(`-# ${issues.length} unavailable role(s) are hidden from this panel.`);

  const rows = buildRoleRows(panel, guild, entries, { disabled });
  return accentCard({
    accent: panel.color || EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // ROLE PANEL",
    heading: panel.title || "Role Panel",
    body,
    rows,
    footer: "SYSTEM 128 // choose your roles",
  });
}

/**
 * Build a Components V2 payload for a role panel
 * @param {object} panel
 * @param {import("discord.js").Guild} guild
 * @param {object} [options]
 */
function buildPanelPayload(panel, guild, options = {}) {
  return buildV2Payload([buildPanelCard(panel, guild, options)]);
}

/**
 * Legacy embed fallback payload (used only if V2 edit fails)
 * @param {object} panel
 * @param {import("discord.js").Guild} guild
 */
function buildLegacyPanelPayload(panel, guild) {
  const { entries } = safeEntries(guild, panel);
  return {
    content: null,
    embeds: [buildLegacyPanelEmbed(panel, guild)],
    components: buildRoleRows(panel, guild, entries),
  };
}

/**
 * Re-render the stored panel message after its roles/mode changed
 * @param {import("@src/structures").BotClient} client
 * @param {object} panel
 */
async function refreshPanelMessage(client, panel) {
  if (!panel || !client) return false;
  const guild = client.guilds.cache.get(panel.guild_id);
  if (!guild) return false;

  const channel =
    guild.channels.cache.get(panel.channel_id) ||
    (await guild.channels.fetch(panel.channel_id).catch(() => null));
  if (!channel || !channel.isTextBased()) return false;

  const message = await channel.messages.fetch(panel.message_id).catch(() => null);
  if (!message) return false;

  try {
    await editV2(message, [buildPanelCard(panel, guild)]);
    return true;
  } catch (ex) {
    error("refreshPanelMessage v2", ex);
  }

  try {
    const { entries } = safeEntries(guild, panel);
    await message.edit({
      content: null,
      embeds: [buildLegacyPanelEmbed(panel, guild)],
      components: buildRoleRows(panel, guild, entries),
    });
    return true;
  } catch (ex) {
    error("refreshPanelMessage legacy", ex);
    return false;
  }
}

/**
 * Make sure every reaction role panel entry has its reaction on the message
 * @param {import("discord.js").Message} message
 * @param {object} panel
 * @param {import("discord.js").Guild} guild
 */
async function ensurePanelReactions(message, panel, guild) {
  if (!message || panel?.mode !== "REACTION") return;
  const { entries } = safeEntries(guild, panel);
  for (const entry of entries) {
    const emoji = resolveReactionEmoji(guild, entry.emote);
    if (!emoji) continue;
    const already = message.reactions.cache.some((reaction) => reactionMatchesEntry(reaction, entry));
    if (already) continue;
    await message.react(emoji).catch(() => {});
  }

  const me = message.guild?.members?.me;
  if (!me?.permissions.has("ManageMessages")) return;
  for (const reaction of message.reactions.cache.values()) {
    const allowed = entries.some((entry) => reactionMatchesEntry(reaction, entry));
    if (!allowed) await reaction.remove().catch(() => {});
  }
}

/**
 * @param {import("discord.js").MessageReaction} reaction
 * @param {object} entry
 */
function reactionMatchesEntry(reaction, entry) {
  if (!entry?.emote) return false;
  const emoji = reaction.emoji;
  const candidates = new Set([emoji.id, emoji.name, emoji.toString()].filter(Boolean));
  return candidates.has(entry.emote);
}

module.exports = {
  resolveButtonStyle,
  parseStoredEmoji,
  displayEmoji,
  resolveReactionEmoji,
  buildLegacyPanelEmbed,
  buildPanelCard,
  buildPanelPayload,
  buildLegacyPanelPayload,
  buildRoleRows,
  refreshPanelMessage,
  ensurePanelReactions,
  reactionMatchesEntry,
  safeEntries,
};
