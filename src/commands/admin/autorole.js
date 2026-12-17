const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { getAutoroleRules, CONDITIONS } = require("@handlers/autorole");

const CONDITION_INFO = {
  ALL: "every member who joins (humans + bots)",
  HUMAN: "human members only",
  BOT: "bot accounts only",
  BOOSTER: "members currently boosting the server (applied on boost, removed on unboost)",
};

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "autorole",
  description: "manage roles automatically given on join or boost",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    usage: "<add|remove|list|toggle|clear|help>",
    minArgsCount: 1,
    subcommands: [
      { trigger: "add <role> [condition]", description: "add an autorole rule (ALL, HUMAN, BOT, BOOSTER)" },
      { trigger: "remove <role>", description: "remove an autorole rule" },
      { trigger: "list", description: "list autorole rules" },
      { trigger: "toggle <role>", description: "enable or disable an autorole rule" },
      { trigger: "clear", description: "remove all autorole rules" },
      { trigger: "help", description: "explain autorole conditions" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "add",
        description: "add an autorole rule",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "the role to give",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
          {
            name: "condition",
            description: "when the role should be applied (default: ALL)",
            type: ApplicationCommandOptionType.String,
            required: false,
            choices: CONDITIONS.map((c) => ({ name: c, value: c })),
          },
        ],
      },
      {
        name: "remove",
        description: "remove an autorole rule",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "the role to remove",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "list",
        description: "list autorole rules",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "toggle",
        description: "enable or disable an autorole rule",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "the role rule to toggle",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "clear",
        description: "remove all autorole rules",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "help",
        description: "explain autorole conditions",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "help").toLowerCase();
    const settings = data.settings;
    let response;

    if (sub === "add") {
      const tail = args.slice(1);
      if (tail.length === 0) return message.safeReply("Provide a role to add.");
      let condition = "ALL";
      let roleQuery = tail.join(" ").trim();
      const last = tail[tail.length - 1].toUpperCase();
      if (tail.length >= 2 && CONDITIONS.includes(last)) {
        condition = last;
        roleQuery = tail.slice(0, -1).join(" ").trim();
      }
      const role = message.guild.findMatchingRoles(roleQuery)[0];
      if (!role) return message.safeReply(`No role found matching \`${roleQuery}\``);
      response = await addRule(message.guild, settings, role, condition);
    } else if (sub === "remove") {
      const query = args.slice(1).join(" ").trim();
      if (!query) return message.safeReply("Provide a role to remove.");
      const role = message.guild.findMatchingRoles(query)[0];
      if (!role) return message.safeReply(`No role found matching \`${query}\``);
      response = await removeRule(settings, role);
    } else if (sub === "list") {
      response = listRules(message.guild, settings);
    } else if (sub === "toggle") {
      const query = args.slice(1).join(" ").trim();
      if (!query) return message.safeReply("Provide a role rule to toggle.");
      const role = message.guild.findMatchingRoles(query)[0];
      if (!role) return message.safeReply(`No role found matching \`${query}\``);
      response = await toggleRule(settings, role);
    } else if (sub === "clear") {
      response = await clearRules(settings);
    } else if (sub === "help") {
      response = helpEmbed();
    } else {
      response = "Invalid subcommand. Use `autorole <add|remove|list|toggle|clear|help>`";
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;
    let response;

    if (sub === "add") {
      const role = interaction.options.getRole("role");
      const condition = (interaction.options.getString("condition") || "ALL").toUpperCase();
      response = await addRule(interaction.guild, settings, role, condition);
    } else if (sub === "remove") {
      const role = interaction.options.getRole("role");
      response = await removeRule(settings, role);
    } else if (sub === "list") {
      response = listRules(interaction.guild, settings);
    } else if (sub === "toggle") {
      const role = interaction.options.getRole("role");
      response = await toggleRule(settings, role);
    } else if (sub === "clear") {
      response = await clearRules(settings);
    } else if (sub === "help") {
      response = helpEmbed();
    } else {
      response = "Invalid subcommand";
    }

    await interaction.followUp(response);
  },
};

/**
 * Normalize the legacy single autorole field into the rules array
 * @param {object} settings
 */
function normalizeLegacy(settings) {
  if (!Array.isArray(settings.autoroles)) settings.autoroles = [];
  if (settings.autorole) {
    const exists = settings.autoroles.some((r) => r.role_id === settings.autorole);
    if (!exists) settings.autoroles.push({ role_id: settings.autorole, condition: "ALL", enabled: true });
    settings.autorole = null;
  }
}

async function addRule(guild, settings, role, condition) {
  if (!role) return "Select a valid role.";
  if (!CONDITIONS.includes(condition)) return `Invalid condition. Use one of: ${CONDITIONS.join(", ")}`;
  if (role.id === guild.roles.everyone.id) return "You cannot set `@everyone` as an autorole.";
  if (role.managed) return "Oops! That role is managed by an integration.";
  if (!guild.members.me.permissions.has("ManageRoles")) return "I don't have the `ManageRoles` permission.";
  if (role.position >= guild.members.me.roles.highest.position) {
    return "I cannot assign that role — it is above my highest role.";
  }

  normalizeLegacy(settings);
  const existing = settings.autoroles.find((r) => r.role_id === role.id);
  if (existing) {
    existing.condition = condition;
    existing.enabled = true;
  } else {
    settings.autoroles.push({ role_id: role.id, condition, enabled: true });
  }
  await settings.save();
  return `\`SYSTEM 128 // AUTOROLE SAVED\` — ${role.toString()} will be given to **${condition}** (${CONDITION_INFO[condition]}).`;
}

async function removeRule(settings, role) {
  if (!role) return "Select a valid role.";
  normalizeLegacy(settings);
  const before = settings.autoroles.length;
  settings.autoroles = settings.autoroles.filter((r) => r.role_id !== role.id);
  if (settings.autoroles.length === before) return `${role.toString()} is not configured as an autorole.`;
  await settings.save();
  return `\`SYSTEM 128 // AUTOROLE REMOVED\` — ${role.toString()} will no longer be auto-assigned.`;
}

async function toggleRule(settings, role) {
  if (!role) return "Select a valid role.";
  normalizeLegacy(settings);
  const rule = settings.autoroles.find((r) => r.role_id === role.id);
  if (!rule) return `${role.toString()} is not configured as an autorole.`;
  rule.enabled = rule.enabled === false;
  await settings.save();
  return `\`SYSTEM 128 // AUTOROLE ${rule.enabled ? "ENABLED" : "DISABLED"}\` — ${role.toString()} (${rule.condition}).`;
}

async function clearRules(settings) {
  normalizeLegacy(settings);
  if (settings.autoroles.length === 0) return "No autorole rules are configured.";
  settings.autoroles = [];
  await settings.save();
  return "`SYSTEM 128 // AUTOROLE CLEARED` — all autorole rules removed.";
}

function listRules(guild, settings) {
  const rules = getAutoroleRules(settings);
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: "SYSTEM 128 // AUTOROLE RULES", iconURL: guild.iconURL() ?? undefined })
    .setFooter({ text: "Use /autorole help to learn about conditions" });

  if (rules.length === 0) {
    embed.setDescription("No autorole rules configured.\nUse `autorole add <role> [ALL|HUMAN|BOT|BOOSTER]` to add one.");
    return { embeds: [embed] };
  }

  const lines = rules.map((rule) => {
    const role = guild.roles.cache.get(rule.role_id);
    const roleText = role ? role.toString() : `<@&${rule.role_id}> (missing)`;
    const state = rule.enabled === false ? "disabled" : "enabled";
    return `• ${roleText} — **${String(rule.condition || "ALL").toUpperCase()}** · ${state}`;
  });
  embed.setDescription(lines.join("\n").slice(0, 4096));
  return { embeds: [embed] };
}

function helpEmbed() {
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: "SYSTEM 128 // AUTOROLE CONDITIONS" })
    .setDescription(
      "Autoroles are assigned automatically when a member matches their condition.\n\n" +
        CONDITIONS.map((c) => `**${c}** — ${CONDITION_INFO[c]}`).join("\n") +
        "\n\n**Commands**\n" +
        "`autorole add <role> [condition]` — add or update a rule\n" +
        "`autorole remove <role>` — remove a rule\n" +
        "`autorole toggle <role>` — enable/disable a rule\n" +
        "`autorole list` — show all rules\n" +
        "`autorole clear` — remove every rule"
    )
    .setFooter({ text: "SYSTEM 128 // Chilling Domain" });
  return { embeds: [embed] };
}
