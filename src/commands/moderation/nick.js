const { canModerate, logModeration } = require("@helpers/ModUtils");
const { getModResponseEmbed } = require("@helpers/ModResponses");
const { hasModRole } = require("@helpers/ModRoles");
const { getMember } = require("@schemas/Member");
const { ApplicationCommandOptionType } = require("discord.js");

const SELF_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "nick",
  description: "change your nickname or manage other members' nicknames",
  category: "MODERATION",
  botPermissions: ["ManageNicknames"],
  command: {
    enabled: true,
    minArgsCount: 1,
    usage: "<set|reset> [member] [name]",
    subcommands: [
      {
        trigger: "set <name>",
        description: "change your own nickname (24h cooldown)",
      },
      {
        trigger: "set <@member> <name>",
        description: "change another member's nickname (moderators/admins only)",
      },
      {
        trigger: "reset",
        description: "reset your own nickname (24h cooldown)",
      },
      {
        trigger: "reset <@member>",
        description: "reset another member's nickname (moderators/admins only)",
      },
    ],
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "set",
        description: "change a nickname (your own by default)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "name",
            description: "the nickname to set",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
          {
            name: "user",
            description: "target member (moderators only, default: yourself)",
            type: ApplicationCommandOptionType.User,
            required: false,
          },
        ],
      },
      {
        name: "reset",
        description: "reset a nickname (your own by default)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "user",
            description: "target member (moderators only, default: yourself)",
            type: ApplicationCommandOptionType.User,
            required: false,
          },
        ],
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "").toLowerCase();
    if (!["set", "reset"].includes(sub)) {
      return message.safeReply("`SYSTEM 128 // NICK USAGE`\n> `nick set <name>` — change your own nickname\n> `nick set <@member> <name>` — moderators\n> `nick reset [@member]` — reset a nickname");
    }

    if (sub === "set") {
      let target = message.member;
      let name = args.slice(1).join(" ").trim();

      const maybe = await resolveMemberArg(message.guild, args[1]);
      if (maybe && args.length >= 3) {
        target = maybe;
        name = args.slice(2).join(" ").trim();
      }

      if (!name) return message.safeReply("Please specify a nickname.");
      const response = await nickname(message.member, target, name, data.settings);
      return message.safeReply(response);
    }

    // reset
    let target = message.member;
    if (args[1]) {
      const resolved = await resolveMemberArg(message.guild, args[1]);
      if (!resolved) return message.safeReply("Could not find matching member");
      target = resolved;
    }
    const response = await nickname(message.member, target, null, data.settings);
    return message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const actor = await interaction.guild.members.fetch(interaction.user.id).catch(() => interaction.member);
    const userOpt = interaction.options.getUser("user");
    const target = userOpt ? await interaction.guild.members.fetch(userOpt.id).catch(() => null) : actor;
    if (!target) return interaction.followUp("Could not find that member in this server.");

    const name = sub === "set" ? interaction.options.getString("name") : null;
    const response = await nickname(actor, target, name, data.settings);
    await interaction.followUp(response);
  },
};

/**
 * Resolve a member only when the argument is clearly a mention or an ID
 * @param {import("discord.js").Guild} guild
 * @param {string} arg
 */
async function resolveMemberArg(guild, arg) {
  if (!arg) return null;
  if (!arg.match(/^<@!?\d{17,20}>$/) && !/^\d{17,20}$/.test(arg)) return null;
  return guild.resolveMember(arg, true).catch(() => null);
}

/**
 * Moderators/admins: guild owner, Administrator, ManageNicknames permission, or configured mod role
 * @param {import("discord.js").GuildMember} member
 * @param {import("discord.js").Guild} guild
 * @param {object} settings
 */
function isModerator(member, guild, settings) {
  if (!member) return false;
  if (member.id === guild.ownerId) return true;
  if (member.permissions?.has("Administrator") || member.permissions?.has("ManageNicknames")) return true;
  return Boolean(settings && hasModRole(member, settings));
}

async function nickname(actor, target, name, settings) {
  const guild = actor.guild;
  const isSelf = actor.id === target.id;

  if (name) {
    if (name.length > 32) return "`SYSTEM 128 // NICK FAULT` — nicknames must be 32 characters or fewer.";
    if (!name.trim()) return "Please specify a nickname.";
  }

  if (!isSelf) {
    if (!isModerator(actor, guild, settings)) {
      return "`SYSTEM 128 // NICK DENIED` — you can only change your own nickname.";
    }
    if (!canModerate(actor, target)) {
      return `Oops! You cannot manage nickname of ${target.user.username}`;
    }
  }

  if (!canModerate(guild.members.me, target)) {
    return `Oops! I cannot manage nickname of ${target.user.username}`;
  }

  const exempt = isModerator(actor, guild, settings);
  let memberDb = null;

  if (isSelf && !exempt) {
    memberDb = await getMember(guild.id, actor.id);
    const last = memberDb.nickname_last_changed ? new Date(memberDb.nickname_last_changed).getTime() : 0;
    const readyAt = last + SELF_COOLDOWN_MS;
    if (last && Date.now() < readyAt) {
      return `\`SYSTEM 128 // NICK COOLDOWN\` — you can change your nickname again <t:${Math.floor(readyAt / 1000)}:R> (<t:${Math.floor(readyAt / 1000)}:f>).\n> Staff and moderators are exempt from this cooldown.`;
    }
  }

  try {
    const oldName = target.nickname || target.user.username;
    await target.setNickname(name);
    await logModeration(actor, target, name ? "Nickname changed" : "Nickname reset", "NICK", {
      before: oldName,
      after: name || target.user.username,
    });

    if (isSelf && !exempt && memberDb) {
      memberDb.nickname_last_changed = new Date();
      await memberDb.save();
    }

    return getModResponseEmbed("nick", {
      target: target.user.username,
      moderator: actor.user.tag,
      reason: name ? `Nickname changed to ${name}` : "Nickname reset",
      extras: [
        { name: "BEFORE", value: oldName },
        { name: "AFTER", value: name || target.user.username },
      ],
    });
  } catch (ex) {
    return `Failed to ${name ? "change" : "reset"} nickname for ${target.displayName}. Did you provide a valid name?`;
  }
}
