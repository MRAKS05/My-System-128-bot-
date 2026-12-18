const { Collection, EmbedBuilder, GuildMember } = require("discord.js");
const { MODERATION, EMBED_COLORS } = require("@root/config");

// Utils
const { containsLink } = require("@helpers/Utils");
const { error } = require("@helpers/Logger");
const { notifyTarget } = require("@helpers/ModResponses");
const { sendLog } = require("@helpers/LogUtils");

// Schemas
const { getSettings } = require("@schemas/Guild");
const { getMember } = require("@schemas/Member");
const { addModLogToDb } = require("@schemas/ModLog");
const { addTempBan, removeTempBan } = require("@schemas/TempBan");
const { parseDuration, formatDuration } = require("@helpers/duration");
const { hasModRole } = require("@helpers/ModRoles");
const { markBotDeleted } = require("@helpers/BotDeleted");

const DEFAULT_TIMEOUT_HOURS = 24; //hours
const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;

const memberInteract = (issuer, target) => {
  const { guild } = issuer;
  if (guild.ownerId === issuer.id) return true;
  if (guild.ownerId === target.id) return false;
  return issuer.roles.highest.position > target.roles.highest.position;
};

/**
 * @param {import('discord.js').Message} message
 */
const hasImageAttachment = (message) => {
  for (const attachment of message.attachments.values()) {
    if (attachment.contentType?.startsWith("image/")) return true;
    if (/\.(png|jpe?g|gif|webp|bmp)$/i.test(attachment.name || attachment.url || "")) return true;
  }
  return false;
};

/**
 * Remove every removable role from a member (best effort).
 * Skips @everyone, managed roles, roles at/above the bot's highest role and any excluded ids.
 * @param {import('discord.js').GuildMember} member
 * @param {{ exclude?: string[] }} [options]
 * @returns {Promise<number>} number of roles removed
 */
const stripMemberRoles = async (member, { exclude = [] } = {}) => {
  if (!member || !member.guild) return 0;
  const me = member.guild.members.me;
  if (!me) return 0;

  const keep = new Set([member.guild.id, ...exclude.filter(Boolean)]);
  const removable = member.roles.cache.filter((role) => {
    if (keep.has(role.id)) return false;
    if (role.managed) return false;
    if (role.position >= me.roles.highest.position) return false;
    return true;
  });

  if (removable.size === 0) return 0;
  try {
    await member.roles.remove([...removable.keys()], "Roles stripped by moderation action");
    return removable.size;
  } catch (ex) {
    error("stripMemberRoles", ex);
    return 0;
  }
};

/**
 * Send logs to the configured channel and stores in the database
 * @param {import('discord.js').GuildMember} issuer
 * @param {import('discord.js').GuildMember|import('discord.js').User} target
 * @param {string} reason
 * @param {string} type
 * @param {Object} data
 */
const logModeration = async (issuer, target, reason, type, data = {}) => {
  if (!type || !issuer?.guild) return;
  const action = type.toUpperCase();
  const { guild } = issuer;

  try {
    const settings = await getSettings(guild);
    const isMember = target instanceof GuildMember;
    const targetUser = isMember ? target.user : target;
    const targetName = isMember ? target.displayName : targetUser?.tag;
    const targetId = targetUser?.id;
    const targetAvatar = typeof targetUser?.displayAvatarURL === "function" ? targetUser.displayAvatarURL() : null;

    const embed = new EmbedBuilder()
      .setColor(MODERATION.EMBED_COLORS[action] || EMBED_COLORS.BOT_EMBED)
      .setFooter({
        text: `By ${issuer.displayName} • ${issuer.id}`,
        iconURL: issuer.displayAvatarURL(),
      })
      .setTimestamp();

    const fields = [];
    switch (action) {
      case "PURGE":
        fields.push(
          { name: "Purge Type", value: data.purgeType || "UNKNOWN", inline: true },
          { name: "Messages", value: String(data.deletedCount ?? 0), inline: true },
          {
            name: "Channel",
            value: data.channel ? `${data.channel.toString()} [${data.channel.id}]` : "Unknown",
            inline: false,
          }
        );
        break;

      case "NICK":
        if (targetName) fields.push({ name: "Member", value: `${targetName} [${targetId}]`, inline: false });
        fields.push(
          { name: "Before", value: data.before || "None", inline: true },
          { name: "After", value: data.after || "None", inline: true }
        );
        break;

      default:
        if (targetName) {
          fields.push({ name: isMember ? "Member" : "User", value: `${targetName} [${targetId}]`, inline: false });
        }
        fields.push({ name: "Reason", value: reason || "No reason provided", inline: false });

        if (action === "TIMEOUT" && target?.communicationDisabledUntilTimestamp) {
          fields.push({
            name: "Expires",
            value: `<t:${Math.round(target.communicationDisabledUntilTimestamp / 1000)}:R>`,
            inline: true,
          });
        }
        if (action === "MOVE" && data.channel) {
          fields.push({ name: "Moved to", value: data.channel.toString(), inline: true });
        }
        break;
    }

    if (targetAvatar && action !== "PURGE" && action !== "NICK") embed.setThumbnail(targetAvatar);
    embed.setAuthor({ name: `Moderation - ${action}` }).setFields(fields);

    const modLog = await addModLogToDb(issuer, targetUser, reason, action).catch((ex) => error("addModLogToDb", ex));
    if (settings.modlog_channel) await sendLog(guild, settings.modlog_channel, { embeds: [embed] });
    return modLog || true;
  } catch (ex) {
    error("logModeration", ex);
    return null;
  }
};

module.exports = class ModUtils {
  /**
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   */
  static canModerate(issuer, target) {
    return memberInteract(issuer, target);
  }

  /**
   * Strip all removable roles from a member (see stripMemberRoles)
   * @param {import('discord.js').GuildMember} member
   * @param {{ exclude?: string[] }} [options]
   */
  static stripRoles(member, options) {
    return stripMemberRoles(member, options);
  }

  /**
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   * @param {"TIMEOUT"|"KICK"|"SOFTBAN"|"BAN"|"BANISH"} action
   */
  static async addModAction(issuer, target, reason, action) {
    switch (action) {
      case "TIMEOUT":
        return ModUtils.timeoutTarget(issuer, target, DEFAULT_TIMEOUT_HOURS * 60 * 60 * 1000, reason);

      case "KICK":
        return ModUtils.kickTarget(issuer, target, reason);

      case "SOFTBAN":
        return ModUtils.softbanTarget(issuer, target, reason);

      case "BAN":
        return ModUtils.banTarget(issuer, target, reason);

      case "BANISH":
        return ModUtils.banishTarget(issuer, target, reason);
    }
  }
  /**
   * Delete the specified number of messages matching the type
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').BaseGuildTextChannel} channel
   * @param {"ATTACHMENT"|"BOT"|"LINK"|"TOKEN"|"USER"|"ALL"} type
   * @param {number} amount
   * @param {any} argument
   */
  static async purgeMessages(issuer, channel, type, amount, argument) {
    if (!channel.permissionsFor(issuer).has(["ManageMessages", "ReadMessageHistory"])) {
      let hasModRoleAccess = false;
      try {
        const settings = await getSettings(issuer.guild);
        hasModRoleAccess = hasModRole(issuer, settings);
      } catch {
        hasModRoleAccess = false;
      }
      if (!hasModRoleAccess) return "MEMBER_PERM";
    }

    if (!channel.permissionsFor(issuer.guild.members.me).has(["ManageMessages", "ReadMessageHistory"])) {
      return "BOT_PERM";
    }

    const toDelete = new Collection();

    try {
      let messages;
      switch(type) {
        case "ALL":
          messages = await channel.messages.fetch({ limit: amount, cache: false, force: true });
          break;
        case "BOT": {
          messages = await channel.messages.fetch({cache: false, force: true });
          messages = messages.filter(message => message.author.bot).first(amount);
          break;
        }
        case "LINK": {
          messages = await channel.messages.fetch({cache: false, force: true });
          messages = messages.filter(message => containsLink(message.content)).first(amount);
          break;
        }
        case "TOKEN": {
          messages = await channel.messages.fetch({cache: false, force: true });
          messages = messages.filter(message => message.content.includes(argument)).first(amount);
          break;
        }
        case "ATTACHMENT": {
          messages = await channel.messages.fetch({cache: false, force: true });
          messages = messages.filter(message => message.attachments.size > 0).first(amount);
          break;
        }
        case "IMAGE": {
          messages = await channel.messages.fetch({cache: false, force: true });
          messages = messages.filter(hasImageAttachment).first(amount);
          break;
        }
        case "USER": {
          messages = await channel.messages.fetch({cache: false, force: true });
          messages = messages.filter(message => message.author.id === argument).first(amount);
          break;
        }
      }

      for (const message of messages.values()) {
        if (toDelete.size >= amount) break;
        if (!message.deletable) continue;
        if (message.createdTimestamp < Date.now() - 1209600000) continue; // skip messages older than 14 days

        if (type === "ALL") {
          toDelete.set(message.id, message);
        } else if (type === "ATTACHMENT") {
          if (message.attachments.size > 0) {
            toDelete.set(message.id, message);
          }
        } else if (type === "IMAGE") {
          if (hasImageAttachment(message)) {
            toDelete.set(message.id, message);
          }
        } else if (type === "BOT") {
          if (message.author.bot) {
            toDelete.set(message.id, message);
          }
        } else if (type === "LINK") {
          if (containsLink(message.content)) {
            toDelete.set(message.id, message);
          }
        } else if (type === "TOKEN") {
          if (message.content.includes(argument)) {
            toDelete.set(message.id, message);
          }
        } else if (type === "USER") {
          if (message.author.id === argument) {
            toDelete.set(message.id, message);
          }
        }
      }

      if (toDelete.size === 0) return "NO_MESSAGES";
      if (toDelete.size === 1 && toDelete.first().author.id === issuer.id) {
        markBotDeleted(toDelete.first().id);
        await toDelete.first().delete();
        return "NO_MESSAGES";
      }

      for (const message of toDelete.values()) markBotDeleted(message.id);
      const deletedMessages = await channel.bulkDelete(toDelete, true);
      await logModeration(issuer, null, "", "Purge", {
        purgeType: type,
        channel: channel,
        deletedCount: deletedMessages.size,
      });

      return deletedMessages.size;
    } catch (ex) {
      error("purgeMessages", ex);
      return "ERROR";
    }
  }

  /**
   * warns the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async warnTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    try {
      await logModeration(issuer, target, reason, "Warn");
      const memberDb = await getMember(issuer.guild.id, target.id);
      memberDb.warnings += 1;
      const settings = await getSettings(issuer.guild);

      // shared warning action pipeline (manual warns + automod strikes)
      await ModUtils.applyWarningAction(issuer.guild, target, memberDb, settings, "Max warnings reached");

      await memberDb.save();
      await notifyTarget(target, { guild: issuer.guild, action: "warn", reason });
      return true;
    } catch (ex) {
      error("warnTarget", ex);
      return "ERROR";
    }
  }

  /**
   * Apply a moderation action and persist it
   * @param {import('discord.js').Guild} guild
   * @param {import('discord.js').GuildMember|import('discord.js').User} user
   * @param {"BAN"|"TEMPBAN"|"UNBAN"|"KICK"|"TIMEOUT"|"UNTIMEOUT"} action
   * @param {Object} [options]
   * @param {number} [options.duration] duration in milliseconds (TIMEOUT/TEMPBAN)
   * @param {string} [options.reason]
   * @param {import('discord.js').GuildMember} [options.moderator]
   */
  static async punish(guild, user, action, { duration, reason, moderator } = {}) {
    if (!guild || !user) return null;

    const issuer = moderator?.guild ? moderator : guild.members.me;
    if (!issuer) return "BOT_MISSING";

    const act = String(action || "").toUpperCase();
    const targetMember = await guild.members.fetch(user.id).catch(() => null);

    if (targetMember && !memberInteract(issuer, targetMember)) return "MEMBER_PERM";
    if (targetMember && !memberInteract(guild.members.me, targetMember)) return "BOT_PERM";

    try {
      switch (act) {
        case "BAN":
          if (targetMember) await stripMemberRoles(targetMember);
          await notifyTarget(user, { guild, action: "ban", reason });
          await guild.bans.create(user.id, { days: 0, reason });
          break;

        case "TEMPBAN": {
          if (targetMember) await stripMemberRoles(targetMember);
          const ms = duration && duration > 0 ? duration : 24 * 60 * 60 * 1000;
          await notifyTarget(user, { guild, action: "tempban", reason, duration: ms });
          await guild.bans.create(user.id, { days: 0, reason });
          await addTempBan(guild.id, user.id, issuer.id, reason, new Date(Date.now() + ms));
          break;
        }

        case "BANISH": {
          if (!targetMember) return "NOT_MEMBER";
          const settings = await getSettings(guild);
          const banishRole = settings.banish_role ? guild.roles.cache.get(settings.banish_role) : null;
          if (!banishRole) return "NO_BANISH_ROLE";
          if (banishRole.id === guild.id || banishRole.managed) return "INVALID_BANISH_ROLE";
          if (banishRole.position >= guild.members.me.roles.highest.position) return "BOT_PERM";
          await stripMemberRoles(targetMember, { exclude: [banishRole.id] });
          await notifyTarget(user, { guild, action: "banish", reason });
          await targetMember.roles.add(banishRole, reason || "Banishment");
          break;
        }

        case "UNBANISH": {
          if (!targetMember) return "NOT_MEMBER";
          const settings = await getSettings(guild);
          const banishRole = settings.banish_role ? guild.roles.cache.get(settings.banish_role) : null;
          if (!banishRole) return "NO_BANISH_ROLE";
          if (!targetMember.roles.cache.has(banishRole.id)) return "NOT_BANISHED";
          await targetMember.roles.remove(banishRole, reason || "Banishment lifted");
          await notifyTarget(user, { guild, action: "unbanish", reason });
          break;
        }

        case "UNBAN":
          await guild.bans.remove(user.id, reason);
          await removeTempBan(guild.id, user.id);
          await notifyTarget(user, { guild, action: "unban", reason });
          break;

        case "KICK":
          if (!targetMember) return "NOT_MEMBER";
          await stripMemberRoles(targetMember);
          await notifyTarget(user, { guild, action: "kick", reason });
          await targetMember.kick(reason);
          break;

        case "TIMEOUT": {
          if (!targetMember) return "NOT_MEMBER";
          const ms = Math.min(duration && duration > 0 ? duration : DEFAULT_TIMEOUT_HOURS * 60 * 60 * 1000, MAX_TIMEOUT_MS);
          await notifyTarget(user, { guild, action: "timeout", reason, duration: ms });
          await targetMember.timeout(ms, reason);
          break;
        }

        case "UNTIMEOUT":
          if (!targetMember) return "NOT_MEMBER";
          await targetMember.timeout(null, reason);
          await notifyTarget(user, { guild, action: "untimeout", reason });
          break;

        default:
          return "INVALID_ACTION";
      }

      return await logModeration(issuer, user, reason, act);
    } catch (ex) {
      error("punish", ex);
      return null;
    }
  }

  /**
   * Shared warning action pipeline used by manual warnings and automod strikes.
   * Custom escalation rules fire on matching warning counts; the shared max_warn
   * limit/action fires once the count reaches the configured limit.
   * @param {import('discord.js').Guild} guild
   * @param {import('discord.js').GuildMember|import('discord.js').User} target
   * @param {object} memberDb
   * @param {object} settings
   * @param {string} [reason]
   */
  static async applyWarningAction(guild, target, memberDb, settings, reason = "Max warnings reached") {
    if (!guild || !target || !memberDb || !settings) return null;

    const count = Number(memberDb.warnings || 0);
    const member =
      target instanceof GuildMember ? target : await guild.members.fetch(target.id).catch(() => null);

    const rules = Array.isArray(settings.warn_escalation) ? settings.warn_escalation : [];
    if (rules.length > 0 && count > 0) {
      const rule = rules.find((entry) => Number(entry.limit) === count);
      const ruleAction = String(rule?.action || "").toUpperCase();
      if (rule && ["TIMEOUT", "KICK", "BAN"].includes(ruleAction)) {
        const duration = ruleAction === "TIMEOUT" ? parseDuration(rule.duration || "1h") || 60 * 60 * 1000 : null;
        const result = await ModUtils.punish(guild, member?.user ?? target.user ?? target, ruleAction, {
          duration,
          reason: reason || `Automatic: reached ${count} warnings`,
          moderator: guild.members.me,
        });
        if (result && typeof result !== "string") {
          return `${ruleAction}${duration ? ` ${formatDuration(duration)}` : ""} (reached ${count} warnings)`;
        }
      }
    }

    const limit = Number(settings.max_warn?.limit ?? settings.automod?.strikes ?? 10);
    const action = String(settings.max_warn?.action || settings.automod?.action || "TIMEOUT").toUpperCase();
    if (member && count >= limit && ["TIMEOUT", "KICK", "BAN"].includes(action)) {
      await ModUtils.addModAction(guild.members.me, member, reason, action).catch(() => {});
      memberDb.warnings = 0;
      return `${action} (reached ${count} warnings)`;
    }
    return null;
  }

  /**
   * Timeouts(aka mutes) the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {number} ms
   * @param {string} reason
   */
  static async timeoutTarget(issuer, target, ms, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";
    if (target.communicationDisabledUntilTimestamp - Date.now() > 0) return "ALREADY_TIMEOUT";

    try {
      await target.timeout(ms, reason);
      await notifyTarget(target, { guild: issuer.guild, action: "timeout", reason, duration: ms });
      await logModeration(issuer, target, reason, "Timeout");
      return true;
    } catch (ex) {
      error("timeoutTarget", ex);
      return "ERROR";
    }
  }

  /**
   * UnTimeouts(aka mutes) the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async unTimeoutTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";
    if (target.communicationDisabledUntilTimestamp - Date.now() < 0) return "NO_TIMEOUT";

    try {
      await target.timeout(null, reason);
      await notifyTarget(target, { guild: issuer.guild, action: "untimeout", reason });
      await logModeration(issuer, target, reason, "UnTimeout");
      return true;
    } catch (ex) {
      error("unTimeoutTarget", ex);
      return "ERROR";
    }
  }

  /**
   * kicks the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async kickTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    try {
      await stripMemberRoles(target);
      await notifyTarget(target, { guild: issuer.guild, action: "kick", reason });
      await target.kick(reason);
      await logModeration(issuer, target, reason, "Kick");
      return true;
    } catch (ex) {
      error("kickTarget", ex);
      return "ERROR";
    }
  }

  /**
   * Softbans the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async softbanTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    try {
      await stripMemberRoles(target);
      await notifyTarget(target, { guild: issuer.guild, action: "softban", reason });
      await target.ban({ deleteMessageDays: 7, reason });
      await issuer.guild.members.unban(target.user);
      await logModeration(issuer, target, reason, "Softban");
      return true;
    } catch (ex) {
      error("softbanTarget", ex);
      return "ERROR";
    }
  }

  /**
   * Bans the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').User} target
   * @param {string} reason
   */
  static async banTarget(issuer, target, reason) {
    const targetMem = await issuer.guild.members.fetch(target.id).catch(() => {});

    if (targetMem && !memberInteract(issuer, targetMem)) return "MEMBER_PERM";
    if (targetMem && !memberInteract(issuer.guild.members.me, targetMem)) return "BOT_PERM";

    try {
      if (targetMem) await stripMemberRoles(targetMem);
      await notifyTarget(target, { guild: issuer.guild, action: "ban", reason });
      await issuer.guild.bans.create(target.id, { days: 0, reason });
      await logModeration(issuer, target, reason, "Ban");
      return true;
    } catch (ex) {
      error(`banTarget`, ex);
      return "ERROR";
    }
  }

  /**
   * Strips every removable role then assigns the configured banish role
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async banishTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    try {
      const settings = await getSettings(issuer.guild);
      const banishRole = settings.banish_role ? issuer.guild.roles.cache.get(settings.banish_role) : null;
      if (!banishRole) return "NO_BANISH_ROLE";
      if (banishRole.id === issuer.guild.id || banishRole.managed) return "INVALID_BANISH_ROLE";
      if (banishRole.position >= issuer.guild.members.me.roles.highest.position) return "BOT_PERM";

      await stripMemberRoles(target, { exclude: [banishRole.id] });
      await notifyTarget(target, { guild: issuer.guild, action: "banish", reason });
      await target.roles.add(banishRole, reason || "Banishment");
      await logModeration(issuer, target, reason, "Banish");
      return true;
    } catch (ex) {
      error("banishTarget", ex);
      return "ERROR";
    }
  }

  /**
   * Removes the configured banish role from a member
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async unbanishTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    try {
      const settings = await getSettings(issuer.guild);
      const banishRole = settings.banish_role ? issuer.guild.roles.cache.get(settings.banish_role) : null;
      if (!banishRole) return "NO_BANISH_ROLE";
      if (!target.roles.cache.has(banishRole.id)) return "NOT_BANISHED";

      await target.roles.remove(banishRole, reason || "Banishment lifted");
      await notifyTarget(target, { guild: issuer.guild, action: "unbanish", reason });
      await logModeration(issuer, target, reason, "UnBanish");
      return true;
    } catch (ex) {
      error("unbanishTarget", ex);
      return "ERROR";
    }
  }

  /**
   * Bans the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').User} target
   * @param {string} reason
   */
  static async unBanTarget(issuer, target, reason) {
    try {
      await issuer.guild.bans.remove(target, reason);
      await notifyTarget(target, { guild: issuer.guild, action: "unban", reason });
      await logModeration(issuer, target, reason, "UnBan");
      return true;
    } catch (ex) {
      error(`unBanTarget`, ex);
      return "ERROR";
    }
  }

  /**
   * Voice mutes the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async vMuteTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    if (!target.voice.channel) return "NO_VOICE";
    if (target.voice.mute) return "ALREADY_MUTED";

    try {
      await target.voice.setMute(true, reason);
      await notifyTarget(target, { guild: issuer.guild, action: "vmute", reason });
      await logModeration(issuer, target, reason, "Vmute");
      return true;
    } catch (ex) {
      error(`vMuteTarget`, ex);
      return "ERROR";
    }
  }

  /**
   * Voice unmutes the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async vUnmuteTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    if (!target.voice.channel) return "NO_VOICE";
    if (!target.voice.mute) return "NOT_MUTED";

    try {
      await target.voice.setMute(false, reason);
      await notifyTarget(target, { guild: issuer.guild, action: "vunmute", reason });
      await logModeration(issuer, target, reason, "Vunmute");
      return true;
    } catch (ex) {
      error(`vUnmuteTarget`, ex);
      return "ERROR";
    }
  }

  /**
   * Deafens the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async deafenTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    if (!target.voice.channel) return "NO_VOICE";
    if (target.voice.deaf) return "ALREADY_DEAFENED";

    try {
      await target.voice.setDeaf(true, reason);
      await notifyTarget(target, { guild: issuer.guild, action: "deafen", reason });
      await logModeration(issuer, target, reason, "Deafen");
      return true;
    } catch (ex) {
      error(`deafenTarget`, ex);
      return `Failed to deafen ${target.user.tag}`;
    }
  }

  /**
   * UnDeafens the target and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async unDeafenTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    if (!target.voice.channel) return "NO_VOICE";
    if (!target.voice.deaf) return "NOT_DEAFENED";

    try {
      await target.voice.setDeaf(false, reason);
      await notifyTarget(target, { guild: issuer.guild, action: "undeafen", reason });
      await logModeration(issuer, target, reason, "Undeafen");
      return true;
    } catch (ex) {
      error(`unDeafenTarget`, ex);
      return "ERROR";
    }
  }

  /**
   * Disconnects the target from voice channel and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   */
  static async disconnectTarget(issuer, target, reason) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    if (!target.voice.channel) return "NO_VOICE";

    try {
      await target.voice.disconnect(reason);
      await notifyTarget(target, { guild: issuer.guild, action: "disconnect", reason });
      await logModeration(issuer, target, reason, "Disconnect");
      return true;
    } catch (ex) {
      error(`unDeafenTarget`, ex);
      return "ERROR";
    }
  }

  /**
   * Moves the target to another voice channel and logs to the database, channel
   * @param {import('discord.js').GuildMember} issuer
   * @param {import('discord.js').GuildMember} target
   * @param {string} reason
   * @param {import('discord.js').VoiceChannel|import('discord.js').StageChannel} channel
   */
  static async moveTarget(issuer, target, reason, channel) {
    if (!memberInteract(issuer, target)) return "MEMBER_PERM";
    if (!memberInteract(issuer.guild.members.me, target)) return "BOT_PERM";

    if (!target.voice?.channel) return "NO_VOICE";
    if (target.voice.channelId === channel.id) return "ALREADY_IN_CHANNEL";

    if (!channel.permissionsFor(target).has(["ViewChannel", "Connect"])) return "TARGET_PERM";

    try {
      await target.voice.setChannel(channel, reason);
      await notifyTarget(target, { guild: issuer.guild, action: "move", reason });
      await logModeration(issuer, target, reason, "Move", { channel });
      return true;
    } catch (ex) {
      error(`moveTarget`, ex);
      return "ERROR";
    }
  }
};

module.exports.logModeration = logModeration;
