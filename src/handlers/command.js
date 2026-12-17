const { EmbedBuilder, ApplicationCommandOptionType, MessageFlags } = require("discord.js");
const { PREFIX_COMMANDS, EMBED_COLORS } = require("@root/config");
const { timeformat } = require("@helpers/Utils");
const ResponseUI = require("@helpers/ResponseUI");
const { getSettings } = require("@schemas/Guild");
const { canUseModerationCommand } = require("@helpers/ModRoles");

const cooldownCache = new Map();

/**
 * Moderation commands may be used by members holding a configured moderator role
 * @param {import("discord.js").GuildMember} member
 * @param {import("discord.js").Guild} guild
 * @param {import("@structures/Command")} cmd
 */
const MOD_ROLE_BLOCKED_PERMS = ["Administrator", "ManageGuild", "ManageRoles"];
const isModerationRoleBypass = async (member, guild, cmd) => {
  if (cmd.category !== "MODERATION") return false;
  if ((cmd.userPermissions || []).some((perm) => MOD_ROLE_BLOCKED_PERMS.includes(perm))) return false;
  return canUseModerationCommand(member, guild);
};

module.exports = {
  /**
   * @param {import('discord.js').Message} message
   * @param {import("@structures/Command")} cmd
   * @param {object} settings
   * @param {string} [invokeArg]
   * @param {string[]} [argsArg]
   */
  handlePrefixCommand: async function (message, cmd, settings, invokeArg, argsArg) {
    const prefix = settings.prefix;
    let args = argsArg;
    let invoke = invokeArg;

    if (!Array.isArray(args) || !invoke) {
      const parts = message.content.slice(prefix.length).trim().split(/\s+/).filter(Boolean);
      invoke = (invoke || parts.shift() || cmd.name).toLowerCase();
      args = Array.isArray(args) ? args : parts;
    }

    const data = {};
    data.settings = settings;
    data.prefix = prefix;
    data.invoke = invoke;

    const sendPerm = message.channel.isThread?.() ? "SendMessagesInThreads" : "SendMessages";
    if (!message.channel.permissionsFor(message.guild.members.me).has(sendPerm)) return;

    // callback validations
    if (cmd.validations) {
      for (const validation of cmd.validations) {
        if (!validation.callback(message)) {
          return message.safeReply(validation.message);
        }
      }
    }

    // check user permissions
    if (cmd.userPermissions && cmd.userPermissions?.length > 0) {
      if (!message.channel.permissionsFor(message.member).has(cmd.userPermissions)) {
        if (!(await isModerationRoleBypass(message.member, message.guild, cmd))) {
          return message.safeReply(ResponseUI.missingUserPermissions(cmd.userPermissions));
        }
      }
    }

    // check bot permissions
    if (cmd.botPermissions && cmd.botPermissions.length > 0) {
      if (!message.channel.permissionsFor(message.guild.members.me).has(cmd.botPermissions)) {
        return message.safeReply(ResponseUI.missingBotPermissions(cmd.botPermissions));
      }
    }

    // minArgs count
    if (cmd.command.minArgsCount > args.length) {
      return message.safeReply(ResponseUI.missingArgs());
    }

    // validate subcommand
    if (args.length > 0 && !isKnownSubcommand(cmd, args[0])) {
      const usageEmbed = this.getCommandUsage(cmd, prefix, invoke);
      return message.safeReply({ embeds: [usageEmbed] });
    }

    // cooldown check
    if (cmd.cooldown > 0) {
      const remaining = getRemainingCooldown(message.author.id, cmd);
      if (remaining > 0) {
        return message.safeReply(ResponseUI.cooldown(remaining));
      }
    }

    try {
      await cmd.messageRun(message, args, data);
    } catch (ex) {
      message.client.logger.error("messageRun", ex);
      message.safeReply(ResponseUI.commandError());
    } finally {
      if (cmd.cooldown > 0) applyCooldown(message.author.id, cmd);
    }
  },

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  handleSlashCommand: async function (interaction) {
    const cmd = interaction.client.slashCommands.get(interaction.commandName);
    if (!cmd) {
      return interaction
        .reply({ content: ResponseUI.unknownCommandInternal(), flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }

    // callback validations
    if (cmd.validations) {
      for (const validation of cmd.validations) {
        if (!validation.callback(interaction)) {
          return interaction.reply({
            content: validation.message,
            flags: MessageFlags.Ephemeral,
          });
        }
      }
    }

    // user permissions
    if (interaction.member && cmd.userPermissions?.length > 0) {
      if (!interaction.member.permissions.has(cmd.userPermissions)) {
        if (!(await isModerationRoleBypass(interaction.member, interaction.guild, cmd))) {
          return interaction.reply({
            content: ResponseUI.missingUserPermissions(cmd.userPermissions),
            flags: MessageFlags.Ephemeral,
          });
        }
      }
    }

    // bot permissions
    if (cmd.botPermissions && cmd.botPermissions.length > 0) {
      if (!interaction.guild.members.me.permissions.has(cmd.botPermissions)) {
        return interaction.reply({
          content: ResponseUI.missingBotPermissions(cmd.botPermissions),
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    // cooldown check
    if (cmd.cooldown > 0) {
      const remaining = getRemainingCooldown(interaction.user.id, cmd);
      if (remaining > 0) {
        return interaction.reply({
          content: ResponseUI.cooldown(remaining),
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    try {
      await interaction.deferReply(cmd.slashCommand.ephemeral ? { flags: MessageFlags.Ephemeral } : {});
      const settings = await getSettings(interaction.guild);
      await cmd.interactionRun(interaction, { settings });
    } catch (ex) {
      await interaction.followUp(ResponseUI.commandError());
      interaction.client.logger.error("interactionRun", ex);
    } finally {
      if (cmd.cooldown > 0) applyCooldown(interaction.user.id, cmd);
    }
  },

  /**
   * Build a usage embed for this command
   * @param {import('@structures/Command')} cmd - command object
   * @param {string} prefix - guild bot prefix
   * @param {string} invoke - alias that was used to trigger this command
   * @param {string} [title] - the embed title
   */
  getCommandUsage(cmd, prefix = PREFIX_COMMANDS.DEFAULT_PREFIX, invoke, title = "Usage") {
    let desc = "";
    if (cmd.command.subcommands && cmd.command.subcommands.length > 0) {
      cmd.command.subcommands.forEach((sub) => {
        desc += `\`${prefix}${invoke || cmd.name} ${sub.trigger}\`\n❯ ${sub.description}\n\n`;
      });
      if (cmd.cooldown) {
        desc += `**Cooldown:** ${timeformat(cmd.cooldown)}`;
      }
    } else {
      desc += `\`\`\`css\n${prefix}${invoke || cmd.name} ${cmd.command.usage}\`\`\``;
      if (cmd.description !== "") desc += `\n**Help:** ${cmd.description}`;
      if (cmd.cooldown) desc += `\n**Cooldown:** ${timeformat(cmd.cooldown)}`;
    }

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setAuthor({ name: `SYSTEM 128 // ${String(title).toUpperCase()}` })
      .setDescription(desc)
      .setFooter({ text: "SYSTEM 128 // COMMAND INDEX" });
    return embed;
  },

  /**
   * @param {import('@structures/Command')} cmd - command object
   */
  getSlashUsage(cmd) {
    let desc = "";
    if (cmd.slashCommand.options?.find((o) => o.type === ApplicationCommandOptionType.Subcommand)) {
      const subCmds = cmd.slashCommand.options.filter((opt) => opt.type === ApplicationCommandOptionType.Subcommand);
      subCmds.forEach((sub) => {
        desc += `\`/${cmd.name} ${sub.name}\`\n❯ ${sub.description}\n\n`;
      });
    } else {
      desc += `\`/${cmd.name}\`\n\n**Help:** ${cmd.description}`;
    }

    if (cmd.cooldown) {
      desc += `\n**Cooldown:** ${timeformat(cmd.cooldown)}`;
    }

    return new EmbedBuilder()
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setAuthor({ name: "SYSTEM 128 // COMMAND USAGE" })
      .setDescription(desc)
      .setFooter({ text: "SYSTEM 128 // COMMAND INDEX" });
  },
};

/**
 * Check whether the supplied token matches a subcommand trigger of the command
 * @param {import("@structures/Command")} cmd
 * @param {string} input
 */
function isKnownSubcommand(cmd, input) {
  const subcommands = cmd.command?.subcommands;
  if (!Array.isArray(subcommands) || subcommands.length === 0) return true;

  const token = String(input || "").toLowerCase();
  if (!token) return false;

  for (const sub of subcommands) {
    const trigger = String(sub?.trigger || "").toLowerCase().trim();
    if (!trigger) continue;
    const first = trigger.split(/\s+/)[0];
    if (first.startsWith("<") || first.startsWith("[") || first.startsWith("{")) return true;
    if (first.split("|").includes(token)) return true;
  }

  return false;
}

/**
 * @param {string} memberId
 * @param {object} cmd
 */
function applyCooldown(memberId, cmd) {
  const key = cmd.name + "|" + memberId;
  cooldownCache.set(key, Date.now());
}

/**
 * @param {string} memberId
 * @param {object} cmd
 */
function getRemainingCooldown(memberId, cmd) {
  const key = cmd.name + "|" + memberId;
  if (cooldownCache.has(key)) {
    const remaining = (Date.now() - cooldownCache.get(key)) * 0.001;
    if (remaining > cmd.cooldown) {
      cooldownCache.delete(key);
      return 0;
    }
    return cmd.cooldown - remaining;
  }
  return 0;
}
