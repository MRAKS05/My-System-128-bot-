const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { error } = require("@helpers/Logger");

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
 * Build the panel embed (title/description/role list)
 * @param {object} panel
 * @param {import("discord.js").Guild} guild
 */
function buildPanelEmbed(panel, guild) {
  const embed = new EmbedBuilder()
    .setColor(panel.color || EMBED_COLORS.BOT_EMBED)
    .setAuthor({
      name: "SYSTEM 128 // ROLE PANEL",
      iconURL: guild?.iconURL() ?? undefined,
    });

  if (panel.title) embed.setTitle(panel.title.slice(0, 256));
  if (panel.description) embed.setDescription(panel.description.slice(0, 4096));

  const roles = Array.isArray(panel.roles) ? panel.roles : [];
  if (roles.length > 0) {
    const lines = roles.slice(0, 25).map((entry) => {
      const role = guild?.roles.cache.get(entry.role_id);
      const roleText = role ? role.toString() : `<@&${entry.role_id}>`;
      const emote = parseStoredEmoji(entry.emote);
      let emojiText = "";
      if (typeof emote === "string") emojiText = `${emote} `;
      else if (emote?.id) {
        const guildEmoji = guild?.emojis?.cache?.get(emote.id);
        emojiText = guildEmoji ? `${guildEmoji} ` : "";
      }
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

/**
 * Build message payload (embed + components) for a role panel
 * @param {object} panel
 * @param {import("discord.js").Guild} guild
 */
function buildPanelPayload(panel, guild) {
  const embed = buildPanelEmbed(panel, guild);
  const rows = [];
  const roles = (Array.isArray(panel.roles) ? panel.roles : []).filter((entry) => entry.role_id);

  if (panel.mode === "BUTTON" && roles.length > 0) {
    for (let i = 0; i < Math.min(roles.length, 25); i += 5) {
      const chunk = roles.slice(i, i + 5);
      const row = new ActionRowBuilder().addComponents(
        chunk.map((entry) => {
          const role = guild?.roles.cache.get(entry.role_id);
          const label = (entry.label || role?.name || "Role").slice(0, 80);
          const button = new ButtonBuilder()
            .setCustomId(`rr:btn:${panel.message_id}:${entry.role_id}`)
            .setLabel(label)
            .setStyle(resolveButtonStyle(entry.style));
          const emoji = parseStoredEmoji(entry.emote);
          if (emoji) button.setEmoji(emoji);
          if (!role) button.setDisabled(true);
          return button;
        })
      );
      rows.push(row);
    }
  } else if (panel.mode === "SELECT" && roles.length > 0) {
    const maxValues = panel.behavior === "UNIQUE" ? 1 : Math.min(roles.length, 25);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`rr:select:${panel.message_id}`)
      .setPlaceholder("Select your roles")
      .setMinValues(0)
      .setMaxValues(maxValues)
      .addOptions(
        roles.slice(0, 25).map((entry) => {
          const role = guild?.roles.cache.get(entry.role_id);
          const option = {
            label: (entry.label || role?.name || "Role").slice(0, 100),
            value: entry.role_id,
          };
          if (entry.description) option.description = entry.description.slice(0, 100);
          const emoji = parseStoredEmoji(entry.emote);
          if (emoji) option.emoji = emoji;
          return option;
        })
      );
    rows.push(new ActionRowBuilder().addComponents(menu));
  }

  return { embeds: [embed], components: rows };
}

/**
 * Re-render the stored panel message after its roles/mode changed
 * @param {import("@src/structures").BotClient} client
 * @param {object} panel
 */
async function refreshPanelMessage(client, panel) {
  if (!panel || !client) return;
  const guild = client.guilds.cache.get(panel.guild_id);
  if (!guild) return;

  const channel =
    guild.channels.cache.get(panel.channel_id) ||
    (await guild.channels.fetch(panel.channel_id).catch(() => null));
  if (!channel || !channel.isTextBased()) return;

  const message = await channel.messages.fetch(panel.message_id).catch(() => null);
  if (!message) return;

  const payload = buildPanelPayload(panel, guild);
  await message.edit(payload).catch((ex) => error("refreshPanelMessage", ex));
}

module.exports = {
  resolveButtonStyle,
  parseStoredEmoji,
  buildPanelEmbed,
  buildPanelPayload,
  refreshPanelMessage,
};
