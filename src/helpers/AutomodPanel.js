const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { getSettings } = require("@schemas/Guild");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");
const { applyAutomodPreset } = require("@helpers/AutomodPreset");
const { resolveRoles, splitCommaList } = require("@helpers/AutomodParsing");
const WarnSystem = require("@helpers/WarnSystem");

const getAutomodLadder = (settings) => WarnSystem.getLadder(settings, "automod");
const getLastAutomodRule = (settings) => {
  const ladder = getAutomodLadder(settings);
  return ladder.length ? ladder[ladder.length - 1] : null;
};

const TOGGLES = [
  { key: "anti_links", value: "links", label: "Anti-Links" },
  { key: "anti_invites", value: "invites", label: "Anti-Invites" },
  { key: "anti_spam", value: "spam", label: "Anti-Spam" },
  { key: "anti_attachments", value: "attachments", label: "Anti-Attachments" },
  { key: "anti_ghostping", value: "ghostping", label: "Anti-Ghostping" },
  { key: "duplicates", value: "duplicates", label: "Duplicate Messages" },
  { key: "caps", value: "caps", label: "Excessive Caps" },
  { key: "zalgo", value: "zalgo", label: "Zalgo Text" },
  { key: "debug", value: "debug", label: "Debug (moderate staff)" },
  { key: "raid", value: "raid", label: "Anti-Raid" },
];

const EDITS = [
  {
    value: "limit",
    label: "Automod warning limit",
    getValue: (s) => getLastAutomodRule(s)?.limit ?? s.automod.strikes ?? 10,
  },
  {
    value: "action",
    label: "Automod warning action",
    getValue: (s) => getLastAutomodRule(s)?.action || s.automod.action || "TIMEOUT",
  },
  { value: "max_lines", label: "Max lines per message", getValue: (s) => s.automod.max_lines || 0 },
  { value: "max_mentions", label: "Max user mentions", getValue: (s) => s.automod.max_mentions || 0 },
  { value: "max_role_mentions", label: "Max role mentions", getValue: (s) => s.automod.max_role_mentions || 0 },
  { value: "anti_massmention", label: "Mass mention threshold", getValue: (s) => s.automod.anti_massmention || 0 },
  {
    value: "min_account_age_days",
    label: "Minimum account age (days)",
    getValue: (s) => s.automod.min_account_age_days || 0,
  },
  { value: "link_sensitivity", label: "Link sensitivity", getValue: (s) => s.automod.link_sensitivity || "medium" },
  {
    value: "protected_roles",
    label: "Protected roles (comma-separated)",
    getValue: (s) => (s.automod.protected_roles || []).map((id) => `<@&${id}>`).join(", "),
  },
];

const EDIT_MODALS = {
  limit: { title: "Automod warning limit", label: "Automod warnings/strikes before action (1-1000)" },
  action: { title: "Automod warning action", label: "TIMEOUT, TEMPBAN, KICK, SOFTBAN, BAN or BANISH" },
  max_lines: { title: "Max lines", label: "Max lines per message (0 disables, 0-100)" },
  max_mentions: { title: "Max user mentions", label: "Max user mentions (0 disables, 0-50)" },
  max_role_mentions: { title: "Max role mentions", label: "Max role mentions (0 disables, 0-50)" },
  anti_massmention: { title: "Mass mention threshold", label: "Mentions needed to trigger (0 disables)" },
  min_account_age_days: { title: "Min account age", label: "Minimum account age in days (0-365)" },
  link_sensitivity: { title: "Link sensitivity", label: "low, medium, or high (high adds heuristics)" },
  protected_roles: { title: "Protected roles", label: "Role mentions, IDs or names (comma-separated)" },
};

const isToggleOn = (automod, key) =>
  key === "raid" ? Boolean(automod.raid?.enabled) : Boolean(automod[key]);

function buildStatusEmbed(settings, guild) {
  const { automod } = settings;
  const logChannel = settings.modlog_channel
    ? guild.channels.cache.get(settings.modlog_channel)?.toString() || `<#${settings.modlog_channel}> (missing)`
    : "Not configured";
  const automodLadder = getAutomodLadder(settings);
  const manualLadder = WarnSystem.getLadder(settings, "manual");
  const lastAutomodRule = automodLadder.length ? automodLadder[automodLadder.length - 1] : null;
  const warnLimit = lastAutomodRule?.limit ?? automod.strikes ?? 10;
  const warnAction = lastAutomodRule?.action || automod.action || "TIMEOUT";
  const allowedCount = (automod.allowed_links || []).length;
  const nativePresets = automod.native_presets?.length
    ? automod.native_presets.join(", ").slice(0, 300)
    : "None";
  const sensitivity = automod.link_sensitivity || "medium";
  const preset = automod.preset || "custom";
  const check = (enabled) => (enabled ? "✅" : "❌");
  const off = (value) => (value > 0 ? value : "Off");

  const protection = [
    `${check(automod.anti_links)} Links`,
    `${check(automod.anti_invites)} Invites`,
    `${check(automod.anti_spam)} Spam`,
    `${check(automod.anti_attachments)} Attachments`,
    `${check(automod.anti_ghostping)} Ghostping`,
    `${check(automod.duplicates)} Duplicates`,
    `${check(automod.caps)} Caps`,
    `${check(automod.zalgo)} Zalgo`,
  ].join("\n");

  const limits = [
    `Final **${warnLimit}** → **${warnAction}**`,
    `Lines **${off(automod.max_lines)}**`,
    `Mentions **${off(automod.max_mentions)}** / **${off(automod.max_role_mentions)}**`,
    `Mass ping **${automod.anti_massmention > 0 ? `${automod.anti_massmention}+` : "Off"}**`,
  ].join("\n");

  const linkPolicy = [
    `Sensitivity **${sensitivity}**`,
    `Allowed **${allowedCount}**`,
    `Filtered words **${splitCommaList(automod.badwords).length}**`,
    "Adult sites **blocked**",
  ].join("\n");

  const access = [
    `Whitelist **${(automod.wh_channels || []).length}**`,
    `Ignored **${(automod.ignored_roles || []).length}** / **${(automod.ignored_channels || []).length}**`,
    `Protected roles **${(automod.protected_roles || []).length}**`,
  ].join("\n");

  const raidAge = [
    `Raid **${automod.raid?.enabled ? `${automod.raid.joins} joins / ${automod.raid.window}s` : "Off"}**`,
    `Min age **${automod.min_account_age_days || 0}d**`,
    `Debug **${automod.debug ? "On" : "Off"}**`,
  ].join("\n");

  const color =
    preset === "strict"
      ? EMBED_COLORS.ERROR
      : preset === "relaxed"
      ? EMBED_COLORS.SUCCESS
      : EMBED_COLORS.BOT_EMBED;

  const embed = new EmbedBuilder()
    .setAuthor({ name: guild.name || "Automod", iconURL: guild.iconURL() })
    .setTitle("🛡️ Automod Control")
    .setColor(color)
    .setThumbnail(guild.iconURL())
    .setDescription(
      `**Preset** \`${preset}\` · **Links** \`${sensitivity}\` · **Action** \`${warnAction}\` at \`${warnLimit}\`\n` +
        "-# Toggle protection or edit settings directly below."
    )
    .addFields(
      { name: "🛡️ Protection", value: protection, inline: true },
      { name: "⚡ Limits", value: limits, inline: true },
      { name: "🔗 Link policy", value: linkPolicy, inline: true },
      {
        name: "🎯 Automod ladder",
        value: WarnSystem.formatLadder(automodLadder).slice(0, 1024),
        inline: false,
      },
      {
        name: "📜 Manual ladder",
        value: WarnSystem.formatLadder(manualLadder).slice(0, 1024),
        inline: false,
      },
      { name: "🧩 Access", value: access, inline: true },
      { name: "⏱️ Raid & age", value: raidAge, inline: true },
      {
        name: "📋 Logging & native",
        value: `Log ${logChannel}\nNative **${nativePresets}**`,
        inline: false,
      }
    )
    .setFooter({ text: "System 128 · Automod", iconURL: guild.iconURL() })
    .setTimestamp();

  return embed;
}

function buildStatusPayload(settings, guild) {
  const automod = settings.automod;

  const toggleOptions = TOGGLES.map(({ key, value, label }) => {
    const enabled = isToggleOn(automod, key);
    return {
      label: `${label}: ${enabled ? "ON" : "OFF"}`.slice(0, 100),
      value,
      description: (enabled ? "Currently enabled — select to disable" : "Currently disabled — select to enable").slice(
        0,
        100
      ),
    };
  });

  const editOptions = EDITS.map(({ value, label, getValue }) => ({
    label: label.slice(0, 100),
    value,
    description: `Current: ${String(getValue(settings)).slice(0, 90) || "0"}`,
  }));

  const toggleRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("automod:menu:toggle")
      .setPlaceholder("Toggle protection modules...")
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(toggleOptions)
  );

  const editRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("automod:menu:edit")
      .setPlaceholder("Edit limits, action, links or roles...")
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(editOptions)
  );

  const buttonRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("automod:preset:relaxed")
      .setLabel("🌿 Relaxed")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("automod:preset:recommended")
      .setLabel("✨ Recommended")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("automod:preset:strict").setLabel("🔒 Strict").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("automod:refresh").setLabel("🔄 Refresh").setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [buildStatusEmbed(settings, guild)],
    components: [toggleRow, editRow, buttonRow],
  };
}

function buildEditModal(key, settings) {
  const config = EDIT_MODALS[key];
  const edit = EDITS.find((entry) => entry.value === key);
  const current = edit ? String(edit.getValue(settings) ?? "").slice(0, 400) : "";

  const modal = new ModalBuilder().setCustomId(`automod:modal:${key}`).setTitle(config.title);
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("value")
        .setLabel(config.label)
        .setStyle(TextInputStyle.Short)
        .setRequired(key === "protected_roles" ? false : true)
        .setMaxLength(400)
        .setValue(current)
    )
  );
  return modal;
}

function parseInteger(raw, min, max) {
  if (!/^-?\d+$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < min || value > max) return null;
  return value;
}

function applyEdit(settings, guild, key, raw) {
  const automod = settings.automod;

  if (key === "limit") {
    const limit = parseInteger(raw, 1, 1000);
    if (limit === null) return "Warning limit must be a number between 1 and 1000.";
    const ladder = getAutomodLadder(settings);
    const currentLimit = Number(automod.strikes ?? 0);
    const existing = ladder.find((rule) => rule.limit === currentLimit) || ladder[ladder.length - 1] || null;
    const action = String(existing?.action || automod.action || "TIMEOUT").toUpperCase();
    const result = WarnSystem.upsertRule(guild, settings, "automod", {
      limit,
      action,
      duration: existing?.action === action ? existing.duration : undefined,
    });
    if (!result.ok) return result.error;
    if (existing && existing.limit !== limit) WarnSystem.removeRule(settings, "automod", existing.limit);
    automod.strikes = limit;
    automod.action = action;
    return null;
  }

  if (key === "action") {
    const action = raw.toUpperCase();
    if (!WarnSystem.ACTIONS[action]) {
      return `Action must be one of ${WarnSystem.ACTION_NAMES.join(", ")}.`;
    }
    const ladder = getAutomodLadder(settings);
    const currentLimit = Number(automod.strikes ?? 0);
    const existing = ladder.find((rule) => rule.limit === currentLimit) || ladder[ladder.length - 1] || null;
    const limit = Number(existing?.limit ?? automod.strikes ?? 10);
    const result = WarnSystem.upsertRule(guild, settings, "automod", {
      limit,
      action,
      duration: existing?.action === action ? existing.duration : undefined,
    });
    if (!result.ok) return result.error;
    automod.strikes = limit;
    automod.action = action;
    return null;
  }

  if (key === "max_lines") {
    const value = parseInteger(raw, 0, 100);
    if (value === null) return "Max lines must be a number between 0 and 100.";
    automod.max_lines = value;
    return null;
  }

  if (key === "max_mentions" || key === "max_role_mentions") {
    const value = parseInteger(raw, 0, 50);
    if (value === null) return "Mention limit must be a number between 0 and 50.";
    automod[key] = value;
    return null;
  }

  if (key === "anti_massmention") {
    const value = parseInteger(raw, 0, 50);
    if (value === null) return "Mass mention threshold must be a number between 0 and 50.";
    automod.anti_massmention = value;
    return null;
  }

  if (key === "min_account_age_days") {
    const value = parseInteger(raw, 0, 365);
    if (value === null) return "Minimum account age must be a number between 0 and 365.";
    automod.min_account_age_days = value;
    return null;
  }

  if (key === "link_sensitivity") {
    const level = raw.toLowerCase();
    if (!["low", "medium", "high"].includes(level)) return "Link sensitivity must be `low`, `medium` or `high`.";
    automod.link_sensitivity = level;
    return null;
  }

  if (key === "protected_roles") {
    if (!raw.trim()) {
      automod.protected_roles = [];
      return null;
    }
    const { found, missing } = resolveRoles(guild, raw);
    if (missing.length) return `Could not find role(s): ${missing.join(", ")}`;
    automod.protected_roles = found.map((role) => role.id);
    return null;
  }

  return "Unknown automod setting.";
}

/**
 * Handle automod status panel component interactions
 * @param {import("discord.js").Interaction} interaction
 */
async function handleAutomodInteraction(interaction) {
  try {
    if (!interaction.inGuild()) return;
    const canManage =
      interaction.memberPermissions?.has("ManageGuild") || interaction.member?.permissions?.has("ManageGuild");
    if (!canManage) {
      return interaction
        .reply({
          content: "You need the **Manage Server** permission to change automod settings.",
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }

    const parts = interaction.customId.split(":");
    const kind = parts[1];
    const settings = await getSettings(interaction.guild);
    const guild = interaction.guild;

    if (interaction.isButton()) {
      if (kind === "refresh") {
        return interaction.update(buildStatusPayload(settings, guild));
      }

      if (kind === "preset") {
        const profile = parts[2];
        const result = await applyAutomodPreset(guild, settings, profile, { sync: false });
        if (!result.ok) {
          return interaction
            .reply({ content: result.error, flags: MessageFlags.Ephemeral })
            .catch(() => {});
        }
        await interaction.update(buildStatusPayload(settings, guild));
        await syncNativeAutomod(guild, settings).catch(() => {});
        return;
      }
      return;
    }

    if (interaction.isStringSelectMenu()) {
      const menu = parts[2];
      const value = interaction.values[0];

      if (menu === "toggle") {
        const toggle = TOGGLES.find((entry) => entry.value === value);
        if (!toggle) {
          return interaction
            .reply({ content: "Unknown automod setting.", flags: MessageFlags.Ephemeral })
            .catch(() => {});
        }
        if (toggle.key === "raid") {
          if (!settings.automod.raid) settings.automod.raid = { enabled: false, window: 60, joins: 10 };
          settings.automod.raid.enabled = !settings.automod.raid.enabled;
        } else {
          settings.automod[toggle.key] = !settings.automod[toggle.key];
        }
        await settings.save();
        await interaction.update(buildStatusPayload(settings, guild));
        await syncNativeAutomod(guild, settings).catch(() => {});
        return;
      }

      if (menu === "edit") {
        if (!EDIT_MODALS[value]) {
          return interaction
            .reply({ content: "Unknown automod setting.", flags: MessageFlags.Ephemeral })
            .catch(() => {});
        }
        return interaction.showModal(buildEditModal(value, settings));
      }
      return;
    }

    if (interaction.isModalSubmit()) {
      const key = parts[2];
      if (!EDIT_MODALS[key]) {
        return interaction
          .reply({ content: "Unknown automod setting.", flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
      const raw = interaction.fields.getTextInputValue("value").trim();
      const error = applyEdit(settings, guild, key, raw);
      if (error) {
        return interaction
          .reply({ content: error, flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
      await settings.save();
      const payload = buildStatusPayload(settings, guild);
      if (interaction.isFromMessage()) await interaction.update(payload);
      else {
        await interaction
          .reply({ content: "Automod settings updated.", flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
      await syncNativeAutomod(guild, settings).catch(() => {});
    }
  } catch (ex) {
    interaction.client?.logger?.error("automod panel", ex);
    if (!interaction.replied && !interaction.deferred) {
      await interaction
        .reply({ content: "Failed to update automod settings.", flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }
  }
}

module.exports = {
  buildStatusEmbed,
  buildStatusPayload,
  handleAutomodInteraction,
};
