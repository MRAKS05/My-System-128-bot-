const { ApplicationCommandOptionType } = require("discord.js");
const { getModResponseEmbed } = require("@helpers/ModResponses");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "role",
  description: "adds or removes a role from a member",
  category: "MODERATION",
  botPermissions: ["ManageRoles"],
  userPermissions: ["ManageRoles"],
  command: {
    enabled: true,
    usage: "<add|remove> <ID|@member> <role>",
    minArgsCount: 3,
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "add",
        description: "give a role to a member",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "user",
            description: "the target member",
            type: ApplicationCommandOptionType.User,
            required: true,
          },
          {
            name: "role",
            description: "the role to add",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
      {
        name: "remove",
        description: "take a role from a member",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "user",
            description: "the target member",
            type: ApplicationCommandOptionType.User,
            required: true,
          },
          {
            name: "role",
            description: "the role to remove",
            type: ApplicationCommandOptionType.Role,
            required: true,
          },
        ],
      },
    ],
  },

  async messageRun(message, args) {
    const sub = (args[0] || "").toLowerCase();
    if (!["add", "remove"].includes(sub)) {
      return message.safeReply("`SYSTEM 128 // ROLE FAULT`\n> Usage: `role add|remove <member> <role>`");
    }

    const target = await message.guild.resolveMember(args[1], true);
    if (!target) return message.safeReply(`No member found matching ${args[1]}`);

    const query = args.slice(2).join(" ").trim();
    const role = resolveRole(message.guild, query);
    if (!role) return message.safeReply(`No role found matching \`${query}\``);

    const response = await changeRole(message.guild, target, role, sub === "add", message.author.tag);
    await message.safeReply(response);
  },

  async interactionRun(interaction) {
    const sub = interaction.options.getSubcommand();
    const user = interaction.options.getUser("user");
    const role = interaction.options.getRole("role");

    const target = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!target) return interaction.followUp(`No member found matching ${user.username}`);

    const response = await changeRole(interaction.guild, target, role, sub === "add", interaction.user.tag);
    await interaction.followUp(response);
  },
};

/**
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').GuildMember} target
 * @param {import('discord.js').Role} role
 * @param {boolean} add
 * @param {string} [moderator]
 */
async function changeRole(guild, target, role, add, moderator) {
  if (!role) return "`SYSTEM 128 // ROLE FAULT` — role not found.";

  const me = guild.members.me;
  if (!me || role.position >= me.roles.highest.position) {
    return `\`SYSTEM 128 // ROLE FAULT\` — **${role.name}** is above my highest role.`;
  }
  if (role.managed || role.id === guild.id) {
    return `\`SYSTEM 128 // ROLE FAULT\` — **${role.name}** is managed by an integration.`;
  }

  const has = target.roles.cache.has(role.id);
  if (add && has) return `**${target.user.username}** already has **${role.name}**.`;
  if (!add && !has) return `**${target.user.username}** does not have **${role.name}**.`;

  try {
    if (add) await target.roles.add(role, `Role granted by ${me.user.username}`);
    else await target.roles.remove(role, `Role revoked by ${me.user.username}`);
  } catch {
    return "`SYSTEM 128 // ROLE FAULT` — failed to update the member roles.";
  }

  return getModResponseEmbed(add ? "roleAdd" : "roleRemove", {
    target: target.user.username,
    moderator,
    reason: `${add ? "Granted" : "Revoked"} role ${role.name}`,
    extras: [{ name: "ROLE", value: role.name }],
  });
}

/**
 * Resolve a role by mention, ID, exact name, prefix, substring or a small typo
 * @param {import('discord.js').Guild} guild
 * @param {string} input
 */
function resolveRole(guild, input) {
  if (!input) return null;

  const mention = input.match(/<@&(\d+)>/);
  const id = mention?.[1] || input.match(/^\d{15,21}$/)?.[0];
  if (id) {
    const role = guild.roles.cache.get(id);
    if (role) return role;
  }

  const query = normalize(input.replace(/^@/, ""));
  if (!query) return null;

  const roles = [...guild.roles.cache.values()].filter((role) => role.id !== guild.id && !role.managed);
  const byName = (fn) => roles.filter((role) => fn(normalize(role.name)));

  const tiers = [
    byName((name) => name === query),
    byName((name) => name.startsWith(query)),
    byName((name) => name.includes(query)),
    byName((name) => levenshtein(query, name) <= 2),
  ];

  for (const tier of tiers) {
    if (!tier.length) continue;
    return tier.sort((a, b) => b.position - a.position)[0];
  }

  return null;
}

/**
 * @param {string} text
 */
function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * @param {string} a
 * @param {string} b
 */
function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = previous[j];
      previous[j] = Math.min(
        previous[j] + 1,
        previous[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      diagonal = temp;
    }
  }
  return previous[b.length];
}
