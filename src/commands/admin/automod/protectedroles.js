const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { resolveRoles } = require("@helpers/AutomodParsing");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "protectedroles",
  description: "manage roles that must not be mentioned in messages",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 1,
    aliases: ["protectedrole", "nomentionroles"],
    usage: "<add|remove|list> [role, role]",
    subcommands: [
      { trigger: "add <role>, <role>", description: "add roles that cannot be mentioned (comma-separated)" },
      { trigger: "remove <role>, <role>", description: "remove protected roles (comma-separated)" },
      { trigger: "list", description: "list protected roles" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "add",
        description: "add protected roles",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "a role that must not be mentioned",
            type: ApplicationCommandOptionType.Role,
            required: false,
          },
          {
            name: "roles",
            description: "more roles: mentions, IDs or names separated by commas",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
        ],
      },
      {
        name: "remove",
        description: "remove protected roles",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "role",
            description: "a protected role to remove",
            type: ApplicationCommandOptionType.Role,
            required: false,
          },
          {
            name: "roles",
            description: "more roles: mentions, IDs or names separated by commas",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
        ],
      },
      {
        name: "list",
        description: "list protected roles",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "").toLowerCase();
    const raw = args.slice(1).join(" ").trim();

    let response;
    if (sub === "list") response = listProtectedRoles(message.guild, data.settings);
    else if (sub !== "add" && sub !== "remove") {
      response = "Invalid subcommand. Use `add`, `remove` or `list`.";
    } else if (!raw) {
      return message.safeReply("Provide a role mention, ID or name (comma-separated for multiple).");
    } else {
      const resolved = resolveRoles(message.guild, raw);
      if (!resolved.found.length) {
        return message.safeReply(`No role found matching: ${resolved.missing.join(", ")}`);
      }
      response = await changeProtectedRoles(
        data.settings,
        resolved.found.map((role) => role.id),
        sub === "add",
        resolved.missing
      );
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    let response;

    if (sub === "list") {
      response = listProtectedRoles(interaction.guild, data.settings);
    } else {
      const picked = interaction.options.getRole("role");
      const raw = interaction.options.getString("roles");
      const ids = [];
      let missing = [];

      if (picked) ids.push(picked.id);
      if (raw) {
        const resolved = resolveRoles(interaction.guild, raw);
        ids.push(...resolved.found.map((role) => role.id));
        missing = resolved.missing;
      }
      const uniqueIds = [...new Set(ids)];
      if (!uniqueIds.length) {
        response = missing.length ? `No role found matching: ${missing.join(", ")}` : "Provide a role.";
      } else {
        response = await changeProtectedRoles(data.settings, uniqueIds, sub === "add", missing);
      }
    }

    await interaction.followUp(response);
  },
};

async function changeProtectedRoles(settings, ids, add, missing = []) {
  const list = Array.isArray(settings.automod.protected_roles)
    ? settings.automod.protected_roles
    : (settings.automod.protected_roles = []);
  const changed = [];

  for (const id of ids) {
    const index = list.indexOf(id);
    if (add) {
      if (index >= 0) continue;
      list.push(id);
      changed.push(id);
    } else {
      if (index < 0) continue;
      list.splice(index, 1);
      changed.push(id);
    }
  }

  if (changed.length) await settings.save();

  const lines = [
    `\`SYSTEM 128 // PROTECTED ROLES\` — ${add ? "protected" : "unprotected"}: ${
      changed.map((id) => `<@&${id}>`).join(", ") || "none"
    }`,
  ];
  const untouched = ids.filter((id) => !changed.includes(id));
  if (untouched.length) lines.push(`${add ? "Already protected" : "Not protected"}: ${untouched.map((id) => `<@&${id}>`).join(", ")}`);
  if (missing.length) lines.push(`Not found: ${missing.join(", ")}`);
  return lines.join("\n");
}

function listProtectedRoles(guild, settings) {
  const ids = settings.automod.protected_roles || [];
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: `Automod · Protected Roles (${ids.length})`, iconURL: guild.iconURL() })
    .setDescription(ids.map((id) => `<@&${id}>`).join(", ").slice(0, 4000) || "No protected roles configured.");
  return { embeds: [embed] };
}
