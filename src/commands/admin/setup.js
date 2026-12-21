const { ApplicationCommandOptionType, EmbedBuilder, ChannelType } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { parseDuration } = require("@helpers/duration");
const { getModRoles } = require("@helpers/ModRoles");
const { getSetup } = require("@schemas/ColorRoleSetup");

const ACTIONS = ["TIMEOUT", "KICK", "BAN"];
const LOCKABLE_CHANNEL_TYPES = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
  ChannelType.GuildMedia,
].filter(Boolean);
const { syncNativeAutomod } = require("@helpers/NativeAutomod");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "setup",
  description: "configure moderation roles, warnings and punishments",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 0,
    usage: "<status|modrole|warn|punishment|banish|immunity>",
    subcommands: [
      { trigger: "status", description: "show the current moderation setup" },
      { trigger: "modrole add|remove <role>", description: "manage roles that can use moderation commands" },
      { trigger: "modrole list", description: "list moderator roles" },
      { trigger: "warn limit <number>", description: "set max warnings before a punishment is applied" },
      { trigger: "warn action <timeout|kick|ban>", description: "set punishment applied at max warnings" },
      {
        trigger: "punishment add <warnings> <timeout|kick|ban> [duration]",
        description: "add or update a warning escalation punishment",
      },
      { trigger: "punishment remove <warnings>", description: "remove a warning escalation punishment" },
      { trigger: "punishment list", description: "list warning escalation punishments" },
      { trigger: "punishment clear", description: "clear custom warning escalation punishments" },
      { trigger: "banish <role|off>", description: "set the role assigned to banished members" },
      { trigger: "immunity role add|remove <role>", description: "manage roles immune to lockdown" },
      { trigger: "immunity role list", description: "list lockdown-immune roles" },
      { trigger: "immunity channel add|remove <channel>", description: "manage channels immune to lockdown" },
      { trigger: "immunity channel list", description: "list lockdown-immune channels" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "status",
        description: "show the current moderation setup",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "modrole-add",
        description: "allow a role to use moderation commands",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "the role to add as a moderator role",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "modrole-remove",
        description: "remove a role from moderator roles",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "the moderator role to remove",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "modrole-list",
        description: "list moderator roles",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "warn-limit",
        description: "set max warnings before a punishment is applied",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "amount",
            description: "max number of warnings",
            type: ApplicationCommandOptionType.Integer,
            required: true,
          },
        ],
      },
      {
        name: "warn-action",
        description: "set punishment applied at max warnings",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "action",
            description: "action to perform",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: ACTIONS.map((action) => ({ name: action, value: action })),
          },
        ],
      },
      {
        name: "punishment-add",
        description: "add or update a warning escalation punishment",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "warnings",
            description: "number of warnings that triggers this punishment",
            type: ApplicationCommandOptionType.Integer,
            required: true,
          },
          {
            name: "action",
            description: "action to perform",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: ACTIONS.map((action) => ({ name: action, value: action })),
          },
          {
            name: "duration",
            description: "timeout duration e.g. 10m, 1h (TIMEOUT only, default 1h)",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
        ],
      },
      {
        name: "punishment-remove",
        description: "remove a warning escalation punishment",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "warnings",
            description: "number of warnings of the punishment to remove",
            type: ApplicationCommandOptionType.Integer,
            required: true,
          },
        ],
      },
      {
        name: "punishment-list",
        description: "list warning escalation punishments",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "punishment-clear",
        description: "clear custom warning escalation punishments",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "banish-set",
        description: "set the role assigned to banished members",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "the role assigned when a member is banished",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "banish-clear",
        description: "disable the banish role requirement",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "immunity-role-add",
        description: "make a role immune to lockdown",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "the role to make immune to lockdown",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "immunity-role-remove",
        description: "remove a role from lockdown immunity",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "the role to remove from lockdown immunity",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "immunity-role-list",
        description: "list lockdown-immune roles",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "immunity-channel-add",
        description: "make a channel immune to lockdown",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "the channel to make immune to lockdown",
            type: ApplicationCommandOptionType.Channel,
            channelTypes: LOCKABLE_CHANNEL_TYPES,
            required: true,
          },
        ],
      },
      {
        name: "immunity-channel-remove",
        description: "remove a channel from lockdown immunity",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "the channel to remove from lockdown immunity",
            type: ApplicationCommandOptionType.Channel,
            channelTypes: LOCKABLE_CHANNEL_TYPES,
            required: true,
          },
        ],
      },
      {
        name: "immunity-channel-list",
        description: "list lockdown-immune channels",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const group = (args[0] || "status").toLowerCase();
    const settings = data.settings;
    let response;

    if (group === "status") {
      response = await showStatus(message.guild, settings);
    } else if (group === "modrole") {
      const action = (args[1] || "").toLowerCase();
      if (action === "list") {
        response = listModRoles(message.guild, settings);
      } else if (action === "add" || action === "remove") {
        const query = args.slice(2).join(" ").trim();
        if (!query) return message.safeReply("Mention a role or provide a role ID.");
        const role = message.guild.findMatchingRoles(query)[0];
        if (!role) return message.safeReply(`No role found matching \`${query}\``);
        response = await modifyModRole(message.guild, role, action, settings);
      } else {
        response = "Invalid usage. Use `setup modrole <add|remove|list> [role]`";
      }
    } else if (group === "warn") {
      const action = (args[1] || "").toLowerCase();
      if (action === "limit") {
        response = await setWarnLimit(message.guild, settings, Number.parseInt(args[2], 10));
      } else if (action === "action") {
        response = await setWarnAction(message.guild, settings, args[2]);
      } else {
        response = "Invalid usage. Use `setup warn <limit <number>|action <timeout|kick|ban>>`";
      }
    } else if (group === "punishment") {
      const action = (args[1] || "").toLowerCase();
      if (action === "add") {
        response = await addPunishment(message.guild, settings, args[2], args[3], args[4]);
      } else if (action === "remove") {
        response = await removePunishment(settings, args[2]);
      } else if (action === "list") {
        response = listPunishments(settings);
      } else if (action === "clear") {
        response = await clearPunishments(settings);
      } else {
        response = "Invalid usage. Use `setup punishment <add|remove|list|clear>`";
      }
    } else if (group === "banish") {
      const input = args.slice(1).join(" ").trim();
      if (!input) return message.safeReply("Mention a role or provide a role ID, or use `setup banish off`.");
      if (input.toLowerCase() === "off") {
        response = await setBanishRole(message.guild, settings, null);
      } else {
        const role = message.guild.findMatchingRoles(input)[0];
        if (!role) return message.safeReply(`No role found matching \`${input}\``);
        response = await setBanishRole(message.guild, settings, role);
      }
    } else if (group === "immunity") {
      const kind = (args[1] || "").toLowerCase();
      const action = (args[2] || "").toLowerCase();
      if ((kind === "role" || kind === "channel") && action === "list") {
        response = listLockdownImmunity(message.guild, settings, kind);
      } else if ((kind === "role" || kind === "channel") && (action === "add" || action === "remove")) {
        const query = args.slice(3).join(" ").trim();
        if (!query) {
          return message.safeReply(
            kind === "role" ? "Mention a role or provide a role ID." : "Mention a channel or provide a channel ID."
          );
        }
        if (kind === "role") {
          const role = message.guild.findMatchingRoles(query)[0];
          if (!role) return message.safeReply(`No role found matching \`${query}\``);
          response = await modifyLockdownImmunity(message.guild, settings, "role", role, action);
        } else {
          const channel = message.guild.findMatchingChannels(query, LOCKABLE_CHANNEL_TYPES)[0];
          if (!channel) return message.safeReply(`No channel found matching \`${query}\``);
          response = await modifyLockdownImmunity(message.guild, settings, "channel", channel, action);
        }
      } else {
        response = "Invalid usage. Use `setup immunity <role|channel> <add|remove|list> [target]`";
      }
    } else {
      response = "Invalid subcommand. Use `setup <status|modrole|warn|punishment|banish|immunity>`";
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;
    let response;

    if (sub === "status") {
      response = await showStatus(interaction.guild, settings);
    } else if (sub === "modrole-add") {
      const role = interaction.options.getRole("role");
      response = await modifyModRole(interaction.guild, role, "add", settings);
    } else if (sub === "modrole-remove") {
      const role = interaction.options.getRole("role");
      response = await modifyModRole(interaction.guild, role, "remove", settings);
    } else if (sub === "modrole-list") {
      response = listModRoles(interaction.guild, settings);
    } else if (sub === "warn-limit") {
      response = await setWarnLimit(interaction.guild, settings, interaction.options.getInteger("amount"));
    } else if (sub === "warn-action") {
      response = await setWarnAction(interaction.guild, settings, interaction.options.getString("action"));
    } else if (sub === "punishment-add") {
      response = await addPunishment(
        interaction.guild,
        settings,
        interaction.options.getInteger("warnings"),
        interaction.options.getString("action"),
        interaction.options.getString("duration")
      );
    } else if (sub === "punishment-remove") {
      response = await removePunishment(settings, interaction.options.getInteger("warnings"));
    } else if (sub === "punishment-list") {
      response = listPunishments(settings);
    } else if (sub === "punishment-clear") {
      response = await clearPunishments(settings);
    } else if (sub === "banish-set") {
      const role = interaction.options.getRole("role");
      response = await setBanishRole(interaction.guild, settings, role);
    } else if (sub === "banish-clear") {
      response = await setBanishRole(interaction.guild, settings, null);
    } else if (sub === "immunity-role-add") {
      const role = interaction.options.getRole("role");
      response = await modifyLockdownImmunity(interaction.guild, settings, "role", role, "add");
    } else if (sub === "immunity-role-remove") {
      const role = interaction.options.getRole("role");
      response = await modifyLockdownImmunity(interaction.guild, settings, "role", role, "remove");
    } else if (sub === "immunity-role-list") {
      response = listLockdownImmunity(interaction.guild, settings, "role");
    } else if (sub === "immunity-channel-add") {
      const channel = interaction.options.getChannel("channel");
      response = await modifyLockdownImmunity(interaction.guild, settings, "channel", channel, "add");
    } else if (sub === "immunity-channel-remove") {
      const channel = interaction.options.getChannel("channel");
      response = await modifyLockdownImmunity(interaction.guild, settings, "channel", channel, "remove");
    } else if (sub === "immunity-channel-list") {
      response = listLockdownImmunity(interaction.guild, settings, "channel");
    } else {
      response = "Invalid subcommand";
    }

    await interaction.followUp(response);
  },
};

async function showStatus(guild, settings) {
  const modRoles = getModRoles(settings);
  const colorSetup = await getSetup(guild.id);
  const modRoleText = modRoles.length
    ? modRoles
        .map((id) => {
          const role = guild.roles.cache.get(id);
          return role ? role.toString() : `<@&${id}> (missing)`;
        })
        .join(", ")
    : "None (Discord permissions only)";

  const modlog = settings.modlog_channel ? `<#${settings.modlog_channel}>` : "Disabled";
  const warnLine = `${settings.max_warn?.limit ?? 10} warnings → ${settings.max_warn?.action ?? "TIMEOUT"}`;
  const escalationText = formatRules(settings.warn_escalation);
  const banishRole = settings.banish_role ? guild.roles.cache.get(settings.banish_role) : null;
  const banishText = settings.banish_role
    ? banishRole
      ? banishRole.toString()
      : `<@&${settings.banish_role}> (missing)`
    : "Disabled";

  const autoDeleteRules = Array.isArray(settings.channel_autodelete) ? settings.channel_autodelete : [];
  const autoDeleteText = autoDeleteRules.length
    ? autoDeleteRules
        .map((rule) => `<#${rule.channel_id}> · ${rule.target || "BOTH"} · after ${rule.interval}s`)
        .join("\n")
    : "Disabled";

  const colorRolesText = colorSetup
    ? `Panel ${colorSetup.channel_id ? `<#${colorSetup.channel_id}>` : "not posted"} · ${colorSetup.layout || "SELECT"} · ${(colorSetup.created_role_ids || []).length} bot-created / ${(colorSetup.reused_role_ids || []).length} reused`
    : "Not configured";

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: "SYSTEM 128 // SERVER SETUP", iconURL: guild.iconURL() })
    .addFields(
      { name: "Moderator Roles", value: modRoleText.slice(0, 1024) },
      { name: "Mod Log Channel", value: modlog, inline: true },
      { name: "Max Warnings", value: warnLine, inline: true },
      { name: "Banish Role", value: banishText, inline: true },
      { name: "Lockdown Immune Roles", value: formatImmunityList(guild, settings, "role").slice(0, 1024) },
      { name: "Lockdown Immune Channels", value: formatImmunityList(guild, settings, "channel").slice(0, 1024) },
      { name: "Colour Roles", value: colorRolesText.slice(0, 1024) },
      { name: "Warn Escalation", value: escalationText.slice(0, 1024) },
      { name: "Channel Auto-Delete", value: autoDeleteText.slice(0, 1024) }
    )
    .setFooter({ text: "Use /setup or s!setup to change these settings" });

  return { embeds: [embed] };
}

function getLockdownImmunityIds(settings, kind) {
  const key = kind === "role" ? "immune_roles" : "immune_channels";
  const list = settings?.lockdown?.[key];
  return Array.isArray(list) ? list.filter(Boolean) : [];
}

function formatImmunityList(guild, settings, kind) {
  const ids = getLockdownImmunityIds(settings, kind);
  if (ids.length === 0) return "None";
  return ids
    .map((id) => {
      if (kind === "role") {
        const role = guild.roles.cache.get(id);
        return role ? role.toString() : `<@&${id}> (missing)`;
      }
      const channel = guild.channels.cache.get(id);
      return channel ? channel.toString() : `<#${id}> (missing)`;
    })
    .join(", ");
}

function listLockdownImmunity(guild, settings, kind) {
  const ids = getLockdownImmunityIds(settings, kind);
  const label = kind === "role" ? "role" : "channel";
  if (ids.length === 0) return `No lockdown-immune ${label}s configured.`;

  const lines = ids.map((id) => {
    if (kind === "role") {
      const role = guild.roles.cache.get(id);
      return `• ${role ? role.toString() : `<@&${id}> (missing)`}`;
    }
    const channel = guild.channels.cache.get(id);
    return `• ${channel ? channel.toString() : `<#${id}> (missing)`}`;
  });
  const extra = kind === "role" ? "\n> Moderator roles are immune to lockdown automatically." : "";
  return `**Lockdown-immune ${label}s:**\n${lines.join("\n")}${extra}`;
}

async function modifyLockdownImmunity(guild, settings, kind, target, action) {
  if (!target) return `Select a valid ${kind}.`;
  if (kind === "role" && target.id === guild.roles.everyone.id) {
    return "`@everyone` cannot be a lockdown-immune role.";
  }

  const key = kind === "role" ? "immune_roles" : "immune_channels";
  if (!settings.lockdown) settings.lockdown = {};
  const ids = [...getLockdownImmunityIds(settings, kind)];
  const existing = ids.includes(target.id);

  if (action === "add") {
    if (existing) return `${target.toString()} is already immune to lockdown.`;
    ids.push(target.id);
    settings.lockdown[key] = ids;
    await settings.save();
    return `${target.toString()} is now immune to lockdown.`;
  }

  if (!existing) return `${target.toString()} is not immune to lockdown.`;
  settings.lockdown[key] = ids.filter((id) => id !== target.id);
  await settings.save();
  return `${target.toString()} is no longer immune to lockdown.`;
}

function listModRoles(guild, settings) {
  const modRoles = getModRoles(settings);
  if (modRoles.length === 0) {
    return "No moderator roles configured. Use `setup modrole add <role>` to add one.";
  }

  const lines = modRoles.map((id) => {
    const role = guild.roles.cache.get(id);
    return `• ${role ? role.toString() : `<@&${id}> (missing)`}`;
  });
  return `**Moderator roles:**\n${lines.join("\n")}\n> These roles can use moderation commands without Discord moderation permissions.`;
}

async function modifyModRole(guild, role, action, settings) {
  if (!role) return "Select a valid role.";
  if (role.id === guild.roles.everyone.id) return "You cannot use `@everyone` as a moderator role.";

  const modRoles = [...getModRoles(settings)];
  const existing = modRoles.includes(role.id);

  if (action === "add") {
    if (existing) return `${role.toString()} is already a moderator role.`;
    modRoles.push(role.id);
    settings.mod_roles = modRoles;
    await settings.save();
    return `${role.toString()} can now use moderation commands.`;
  }

  if (!existing) return `${role.toString()} is not a moderator role.`;
  settings.mod_roles = modRoles.filter((id) => id !== role.id);
  await settings.save();
  return `${role.toString()} can no longer use moderation commands.`;
}

async function setBanishRole(guild, settings, role) {
  if (role) {
    if (role.id === guild.roles.everyone.id) return "You cannot use `@everyone` as the banish role.";
    if (role.managed) return "Oops! That role is managed by an integration.";
    if (role.position >= guild.members.me.roles.highest.position) {
      return "I cannot assign that role — it is above my highest role.";
    }
  }

  settings.banish_role = role ? role.id : null;
  await settings.save();
  return role
    ? `\`SYSTEM 128 // BANISH ROLE SET\` — ${role.toString()} will be assigned to banished members.`
    : "`SYSTEM 128 // BANISH ROLE CLEARED` — banish command is now disabled until a role is set.";
}

async function setWarnLimit(guild, settings, limit) {
  if (!Number.isInteger(limit) || limit < 1) return "Max warnings must be a valid number greater than 0.";
  settings.max_warn.limit = limit;
  settings.automod.strikes = limit;
  await settings.save();
  return `Configuration saved! Warning limit (manual warns + automod) is set to ${limit} (action: ${settings.max_warn.action}).`;
}

async function setWarnAction(guild, settings, action) {
  const normalized = String(action || "").toUpperCase();
  if (!ACTIONS.includes(normalized)) {
    return "Not a valid action. Action can be `Timeout`/`Kick`/`Ban`.";
  }

  const permError = checkBotActionPermission(guild, normalized);
  if (permError) return permError;

  settings.max_warn.action = normalized;
  settings.automod.action = normalized;
  await settings.save();
  await syncNativeAutomod(guild, settings).catch(() => {});
  return `Configuration saved! Action at max warnings (manual warns + automod) is set to ${normalized}.`;
}

async function addPunishment(guild, settings, warnings, action, durationInput) {
  const limit = Number(warnings);
  if (!Number.isInteger(limit) || limit < 1) return "Warnings count must be a valid number greater than 0.";

  const normalized = String(action || "").toUpperCase();
  if (!ACTIONS.includes(normalized)) {
    return "Not a valid action. Action can be `Timeout`/`Kick`/`Ban`.";
  }

  let duration = null;
  if (normalized === "TIMEOUT") {
    const input = durationInput || "1h";
    if (!parseDuration(input)) return "Invalid duration. Example: `30m`, `1h`, `1d`.";
    duration = String(input).trim().toLowerCase();
  }

  const permError = checkBotActionPermission(guild, normalized);
  if (permError) return permError;

  const rules = Array.isArray(settings.warn_escalation) ? [...settings.warn_escalation] : [];
  const index = rules.findIndex((rule) => Number(rule.limit) === limit);
  const rule = { limit, action: normalized };
  if (duration) rule.duration = duration;

  if (index >= 0) rules[index] = rule;
  else rules.push(rule);
  rules.sort((a, b) => Number(a.limit) - Number(b.limit));

  settings.warn_escalation = rules;
  await settings.save();
  return `Punishment saved: at ${limit} warnings → ${normalized}${duration ? ` (${duration})` : ""}.`;
}

async function removePunishment(settings, warnings) {
  const limit = Number(warnings);
  if (!Number.isInteger(limit) || limit < 1) return "Warnings count must be a valid number greater than 0.";

  const rules = Array.isArray(settings.warn_escalation) ? settings.warn_escalation : [];
  const filtered = rules.filter((rule) => Number(rule.limit) !== limit);
  if (filtered.length === rules.length) return `No custom punishment configured for ${limit} warnings.`;

  settings.warn_escalation = filtered;
  await settings.save();
  return `Removed custom punishment for ${limit} warnings.`;
}

async function clearPunishments(settings) {
  const rules = Array.isArray(settings.warn_escalation) ? settings.warn_escalation : [];
  if (rules.length === 0) return "No custom escalation punishments are configured.";
  settings.warn_escalation = [];
  await settings.save();
  return "Cleared custom escalation punishments. The shared max-warn limit/action will apply.";
}

function formatRules(rules) {
  if (!Array.isArray(rules) || rules.length === 0) {
    return "None — the shared max-warn limit/action applies.";
  }
  return rules.map((rule) => formatRule(rule, false)).join("\n");
}

function formatRule(rule, isDefault) {
  const duration = rule.action === "TIMEOUT" ? ` (${rule.duration || "1h"})` : "";
  return `${rule.limit} → ${rule.action}${duration}${isDefault ? " (default)" : ""}`;
}

function listPunishments(settings) {
  const rules = Array.isArray(settings.warn_escalation) ? settings.warn_escalation : [];
  const isCustom = rules.length > 0;
  const header = isCustom
    ? "**Custom warning escalation punishments:**"
    : "**Custom warning escalation punishments:**";
  const hint = isCustom
    ? "\n> The shared `maxwarn` limit/action also applies once the warning limit is reached."
    : "\n> No custom rules set — the shared `maxwarn` limit/action applies to manual warns and automod.";
  return `${header}\n${formatRules(rules)}${hint}`;
}

function checkBotActionPermission(guild, action) {
  const me = guild.members.me;
  if (action === "TIMEOUT" && !me.permissions.has("ModerateMembers")) {
    return "I do not have permission to timeout members.";
  }
  if (action === "KICK" && !me.permissions.has("KickMembers")) {
    return "I do not have permission to kick members.";
  }
  if (action === "BAN" && !me.permissions.has("BanMembers")) {
    return "I do not have permission to ban members.";
  }
  return null;
}
