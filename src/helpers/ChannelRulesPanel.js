const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { accentCard, buildV2Payload } = require("@helpers/Cards");
const { resolveRoles } = require("@helpers/AutomodParsing");
const { getSettings } = require("@schemas/Guild");
const {
  COPY,
  isRuleChannel,
  getRule,
  getRules,
  normalizeRule,
  ensureRule,
  isRuleActive,
  hasCustomSticky,
  getEffectiveStickyMode,
  formatExemptRoles,
  summarizeRuleFlags,
  getMissingBotPermissions,
} = require("@helpers/ChannelRules");
const { syncStickyForChannel } = require("@helpers/ChannelSticky");

const PANEL_ERROR = COPY.errors.panelError;

async function replyError(interaction, content) {
  const payload = { content, flags: MessageFlags.Ephemeral };
  if (interaction.deferred || interaction.replied) {
    return interaction.followUp(payload).catch(() => {});
  }
  return interaction.reply(payload).catch(() => {});
}

async function resolveRuleChannel(guild, channelId) {
  if (!guild || !channelId) return null;
  const channel =
    guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !isRuleChannel(channel)) return null;
  return channel;
}

function getStickyModeLabel(rule) {
  const normalized = normalizeRule(rule);
  const mode = getEffectiveStickyMode(normalized);
  if (mode === "auto") return "Auto";
  if (mode === "custom") return "Custom";
  return "Off";
}

function buildPanelBody(guild, channel, rule) {
  const normalized = normalizeRule(rule);
  const missingPermissions = getMissingBotPermissions(channel);
  const lines = [
    `**TARGET** ${channel.toString()} \`${channel.id}\``,
    `**MEDIA-ONLY** ${normalized.media_only ? "ACTIVE" : "STANDBY"} · **NO-LINKS** ${
      normalized.no_links ? "ACTIVE" : "STANDBY"
    }`,
    `**EXEMPT ROLES** ${formatExemptRoles(guild, normalized.exempt_roles)}`,
    `**AUTO STICKY** ${normalized.sticky.auto_enabled ? "ON" : "OFF"} · **EFFECTIVE STICKY** ${getStickyModeLabel(
      normalized
    )}${getEffectiveStickyMode(normalized) === "custom" ? " — custom text overrides auto" : ""}`,
  ];
  if (missingPermissions.length > 0) {
    lines.push(`**BOT CLEARANCE** missing ${missingPermissions.map((perm) => `\`${perm}\``).join(", ")}`);
  }
  if (hasCustomSticky(normalized)) {
    const preview = normalized.sticky.content.replace(/\s+/g, " ").trim().slice(0, 120);
    lines.push(`**STICKY TEXT** ${preview}${normalized.sticky.content.length > 120 ? "…" : ""}`);
  }
  lines.push("-# Protocol controls below. Only Manage Server can operate this panel.");
  return lines.join("\n");
}

function buildPanelRows(guild, settings, channel, rule) {
  const normalized = normalizeRule(rule);

  const toggleRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`chrules:media:${channel.id}`)
      .setLabel(`Media-only: ${normalized.media_only ? "ON" : "OFF"}`)
      .setStyle(normalized.media_only ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`chrules:links:${channel.id}`)
      .setLabel(`No-links: ${normalized.no_links ? "ON" : "OFF"}`)
      .setStyle(normalized.no_links ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`chrules:auto:${channel.id}`)
      .setLabel(`Auto sticky: ${normalized.sticky.auto_enabled ? "ON" : "OFF"}`)
      .setStyle(normalized.sticky.auto_enabled ? ButtonStyle.Success : ButtonStyle.Secondary)
  );

  const actionRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`chrules:exempt:${channel.id}`)
      .setLabel("Exempt roles")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`chrules:stickyedit:${channel.id}`)
      .setLabel("Set sticky text")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`chrules:stickyclear:${channel.id}`)
      .setLabel("Remove custom sticky")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!normalized.sticky.content.trim())
  );

  const rows = [toggleRow, actionRow];

  const configuredOptions = getRules(settings)
    .filter((entry) => entry?.channel_id && entry.channel_id !== channel.id)
    .map((entry) => {
      const target = guild.channels.cache.get(entry.channel_id);
      if (!target || !isRuleChannel(target)) return null;
      const entryRule = normalizeRule(entry);
      return {
        label: `#${target.name}`.slice(0, 100),
        value: target.id,
        description: `${summarizeRuleFlags(entryRule)} · Sticky: ${getStickyModeLabel(entryRule)}`.slice(0, 100),
      };
    })
    .filter(Boolean)
    .slice(0, 24);

  if (configuredOptions.length > 0) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`chrules:switch:${channel.id}`)
          .setPlaceholder("Switch configured channel...")
          .addOptions(configuredOptions)
      )
    );
  }

  return rows;
}

/**
 * Build the Components V2 channel-rules panel
 * @param {import("discord.js").Guild} guild
 * @param {object} settings
 * @param {string} channelId
 * @param {{ephemeral?: boolean}} [options]
 */
function buildChannelRulesPayload(guild, settings, channelId, { ephemeral = false } = {}) {
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !isRuleChannel(channel)) return null;

  const rawRule = getRule(settings, channelId);
  const normalized = normalizeRule(rawRule);
  const card = accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    eyebrow: COPY.eyebrow,
    heading: "Protocol control",
    body: buildPanelBody(guild, channel, normalized),
    rows: buildPanelRows(guild, settings, channel, normalized),
    footer: COPY.panelFooter,
  });
  return buildV2Payload([card], { ephemeral });
}

function buildStickyTextModal(rule, channelId) {
  const normalized = normalizeRule(rule);
  const modal = new ModalBuilder()
    .setCustomId(`chrules:stickytextmodal:${channelId}`)
    .setTitle("Sticky text — System 128");
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("content")
        .setLabel("Sticky text (blank = auto or off)")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
        .setMaxLength(1900)
        .setValue(normalized.sticky.content.slice(0, 1900))
    )
  );
  return modal;
}

function buildExemptRolesModal(guild, rule, channelId) {
  const normalized = normalizeRule(rule);
  const current = normalized.exempt_roles
    .map((roleId) => (guild.roles.cache.has(roleId) ? `<@&${roleId}>` : roleId))
    .join(", ")
    .slice(0, 500);

  const modal = new ModalBuilder()
    .setCustomId(`chrules:exemptmodal:${channelId}`)
    .setTitle("Exempt roles — System 128");
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("roles")
        .setLabel("Role mentions, names or IDs")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
        .setMaxLength(500)
        .setValue(current)
    )
  );
  return modal;
}

async function refreshSticky(interaction, guild, settings, channelId) {
  const result = await syncStickyForChannel(guild, settings, channelId);
  if (!result.ok) {
    interaction.client?.logger?.error?.(
      "channelRulesPanel",
      new Error(`Sticky sync failed in ${channelId}: ${result.error} ${result.message || ""}`)
    );
  }
  return result;
}

async function updatePanel(interaction, guild, settings, channelId) {
  const payload = buildChannelRulesPayload(guild, settings, channelId);
  if (!payload) return replyError(interaction, COPY.errors.unsupportedChannel);
  if (interaction.deferred) return interaction.editReply(payload).catch(() => {});
  return interaction.update(payload).catch(() => {});
}

/**
 * Handle channel-rules panel buttons, select menus and modals
 * @param {import("discord.js").Interaction} interaction
 */
async function handleChannelRulesInteraction(interaction) {
  try {
    if (!interaction.inGuild()) return;
    const canManage =
      interaction.memberPermissions?.has("ManageGuild") || interaction.member?.permissions?.has("ManageGuild");
    if (!canManage) return replyError(interaction, COPY.errors.noManage);

    const parts = String(interaction.customId || "").split(":");
    const action = parts[1];
    const channelId = parts[2];
    const guild = interaction.guild;
    if (!action || !channelId) return;

    const settings = await getSettings(guild);

    if (interaction.isStringSelectMenu()) {
      if (action !== "switch") return;
      const selectedId = interaction.values?.[0];
      const target = await resolveRuleChannel(guild, selectedId);
      if (!target) return replyError(interaction, COPY.errors.unsupportedChannel);
      const payload = buildChannelRulesPayload(guild, settings, target.id);
      if (!payload) return replyError(interaction, COPY.errors.unsupportedChannel);
      await interaction.update(payload).catch(() => {});
      return;
    }

    if (interaction.isModalSubmit()) {
      const channel = await resolveRuleChannel(guild, channelId);
      if (!channel) return replyError(interaction, COPY.errors.unsupportedChannel);
      const missingPermissions = getMissingBotPermissions(channel);
      if (missingPermissions.length > 0) {
        return replyError(interaction, COPY.errors.missingBotPerms(channel.id, missingPermissions));
      }

      if (action === "stickytextmodal") {
        const content = interaction.fields.getTextInputValue("content");
        if (content.length > 1900) return replyError(interaction, COPY.errors.stickyTooLong);

        await interaction.deferUpdate().catch(() => {});
        const rule = ensureRule(settings, channelId);
        rule.sticky.content = content.trim() ? content : "";
        await settings.save();
        await refreshSticky(interaction, guild, settings, channelId);
        await updatePanel(interaction, guild, settings, channelId);
        return;
      }

      if (action === "exemptmodal") {
        const rawRoles = interaction.fields.getTextInputValue("roles").trim();
        let roleIds = [];
        if (rawRoles) {
          const { found, missing } = resolveRoles(guild, rawRoles);
          if (missing.length > 0) return replyError(interaction, COPY.errors.roleMissing(missing));
          roleIds = found.map((role) => role.id);
        }

        await interaction.deferUpdate().catch(() => {});
        const rule = ensureRule(settings, channelId);
        rule.exempt_roles = roleIds;
        await settings.save();
        if (!hasCustomSticky(rule)) await refreshSticky(interaction, guild, settings, channelId);
        await updatePanel(interaction, guild, settings, channelId);
        return;
      }
      return;
    }

    if (!interaction.isButton()) return;

    if (action === "stickyedit") {
      return interaction.showModal(buildStickyTextModal(getRule(settings, channelId), channelId));
    }

    if (action === "exempt") {
      return interaction.showModal(buildExemptRolesModal(guild, getRule(settings, channelId), channelId));
    }

    const channel = await resolveRuleChannel(guild, channelId);
    if (!channel) return replyError(interaction, COPY.errors.unsupportedChannel);
    const missingPermissions = getMissingBotPermissions(channel);

    if (action === "media" || action === "links") {
      const rawRule = getRule(settings, channelId);
      const normalized = normalizeRule(rawRule);
      const enabling = action === "media" ? !normalized.media_only : !normalized.no_links;
      if (enabling && missingPermissions.length > 0) {
        return replyError(interaction, COPY.errors.missingBotPerms(channel.id, missingPermissions));
      }

      await interaction.deferUpdate().catch(() => {});
      const rule = ensureRule(settings, channelId);
      if (action === "media") rule.media_only = enabling;
      else rule.no_links = enabling;
      await settings.save();
      if (!hasCustomSticky(rule)) await refreshSticky(interaction, guild, settings, channelId);
      await updatePanel(interaction, guild, settings, channelId);
      return;
    }

    if (action === "auto") {
      const rawRule = getRule(settings, channelId);
      const normalized = normalizeRule(rawRule);
      const enabling = !normalized.sticky.auto_enabled;
      if (
        enabling &&
        isRuleActive(normalized) &&
        !hasCustomSticky(normalized) &&
        missingPermissions.length > 0
      ) {
        return replyError(interaction, COPY.errors.missingBotPerms(channel.id, missingPermissions));
      }

      await interaction.deferUpdate().catch(() => {});
      const rule = ensureRule(settings, channelId);
      rule.sticky.auto_enabled = enabling;
      await settings.save();
      if (!hasCustomSticky(rule)) await refreshSticky(interaction, guild, settings, channelId);
      await updatePanel(interaction, guild, settings, channelId);
      return;
    }

    if (action === "stickyclear") {
      const rawRule = getRule(settings, channelId);
      if (!rawRule || !hasCustomSticky(rawRule)) {
        return updatePanel(interaction, guild, settings, channelId);
      }
      if (missingPermissions.length > 0) {
        return replyError(interaction, COPY.errors.missingBotPerms(channel.id, missingPermissions));
      }

      await interaction.deferUpdate().catch(() => {});
      const rule = ensureRule(settings, channelId);
      rule.sticky.content = "";
      await settings.save();
      await refreshSticky(interaction, guild, settings, channelId);
      await updatePanel(interaction, guild, settings, channelId);
      return;
    }

    return replyError(interaction, PANEL_ERROR);
  } catch (ex) {
    interaction.client?.logger?.error?.("channelRulesPanel", ex);
    await replyError(interaction, PANEL_ERROR);
  }
}

module.exports = {
  buildChannelRulesPayload,
  handleChannelRulesInteraction,
};
