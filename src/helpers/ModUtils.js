const { Collection, EmbedBuilder, GuildMember } = require("discord.js");
const { MODERATION, EMBED_COLORS } = require("@root/config");

// Utils
const { containsLink } = require("@helpers/Utils");
const { error } = require("@helpers/Logger");
const { notifyTarget } = require("@helpers/ModResponses");
const { sendLog } = require("@helpers/LogUtils");

// Schemas
const { getSettings } = require("@schemas/Guild");
const { addModLogToDb } = require("@schemas/ModLog");
const { addTempBan, removeTempBan } = require("@schemas/TempBan");
const { hasModRole } = require("@helpers/ModRoles");
const { markBotDeleted } = require("@helpers/BotDeleted");
const WarnSystem = require("@helpers/WarnSystem");
const WarnNotice = require("@helpers/WarnNotice");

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

    const clean = (text, max = 1000) =>
      String(text ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max) || "None";
    const actionTitles = {
      BAN: "Member Banned",
      SOFTBAN: "Member Softbanned",
      TEMPBAN: "Temporary Ban",
      UNBAN: "Member Unbanned",
      KICK: "Member Kicked",
      WARN: "Warning Logged",
      UNWARN: "Warning Removed",
      TIMEOUT: "Member Timed Out",
      UNTIMEOUT: "Timeout Lifted",
      BANISH: "Member Banished",
      UNBANISH: "Banishment Lifted",
      VMUTE: "Member Voice Muted",
      VUNMUTE: "Voice Mute Lifted",
      DEAFEN: "Member Deafened",
      UNDEAFEN: "Deafen Lifted",
      DISCONNECT: "Member Disconnected",
      MOVE: "Member Moved",
      NICK: "Nickname Updated",
      PURGE: "Messages Purged",
    };
    const title =
      actionTitles[action] ||
      action
        .toLowerCase()
        .replace(/\b\w/g, (char) => char.toUpperCase());

    const embed = new EmbedBuilder()
      .setColor(MODERATION.EMBED_COLORS[action] || EMBED_COLORS.BOT_EMBED)
      .setAuthor({
        name: "SYSTEM 128 // MODERATION LOG",
        iconURL: guild.client?.user?.displayAvatarURL?.({ size: 128 }) ?? undefined,
      })
      .setTitle(title)
      .setFooter({
        text: `${guild.name} • moderation log`,
        iconURL: guild.iconURL?.() ?? undefined,
      })
      .setTimestamp();

    const fields = [];
    let description;
    switch (action) {
      case "PURGE": {
        const channel = data.channel ? `${data.channel.toString()} [${data.channel.id}]` : "Unknown";
        description = `> **Channel** · ${clean(channel)}\n> **Purged** · ${clean(data.deletedCount ?? 0)} messages`;
        fields.push({ name: "Purge Type", value: clean(data.purgeType || "UNKNOWN", 1024), inline: true });
        break;
      }

      case "NICK":
        description = `> **Before** · ${clean(data.before)}\n> **After** · ${clean(data.after)}`;
        if (targetName) fields.push({ name: "Member", value: `${targetName} [${targetId}]`.slice(0, 1024), inline: true });
        fields.push({ name: "Moderator", value: clean(issuer.displayName, 1024), inline: true });
        break;

      default:
        description = `> **Reason** · ${clean(reason || "No reason provided", 1000)}`;
        if (targetName) fields.push({ name: "Target", value: `${targetName} [${targetId}]`.slice(0, 1024), inline: true });
        fields.push({ name: "Moderator", value: clean(issuer.displayName, 1024), inline: true });

        if (action === "TIMEOUT" && target?.communicationDisabledUntilTimestamp) {
          fields.push({
            name: "Expires",
            value: `<t:${Math.round(target.communicationDisabledUntilTimestamp / 1000)}:R>`,
            inline: true,
          });
        }
        if (action === "MOVE" && data.channel) {
          fields.push({ name: "Moved To", value: clean(data.channel.toString(), 1024), inline: true });
        }
        if (Array.isArray(data.extraFields)) {
          for (const field of data.extraFields.slice(0, 20)) {
            if (field?.name && field?.value !== undefined) {
              fields.push({
                name: String(field.name).slice(0, 256),
                value: String(field.value).slice(0, 1024),
                inline: field.inline ?? false,
              });
            }
          }
        }
        break;
    }

    if (targetAvatar && action !== "PURGE" && action !== "NICK") embed.setThumbnail(targetAvatar);
    embed.setDescription(description.slice(0, 4096)).setFields(fields);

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
      const settings = await getSettings(issuer.guild);
      const result = await WarnSystem.applyWarning(
        issuer.guild,
        target,
        "manual",
        1,
        settings,
        reason || "Manual warning"
      );

      const extraFields = [
        { name: "Manual Warnings", value: String(result.total), inline: true },
        { name: "Next Punishment", value: WarnSystem.formatNext(result.next, "manual"), inline: true },
      ];
      if (result.applied) {
        extraFields.push({
          name: "Escalation",
          value: result.applied.ok
            ? `${WarnSystem.formatRule(result.applied)} — applied`
            : `${WarnSystem.formatRule(result.applied)} — failed: ${
                result.applied.message || WarnSystem.describeFailure(result.applied.status)
              }`,
          inline: false,
        });
      }

      await logModeration(issuer, target, reason, "Warn", { extraFields });
      await WarnNotice.notifyManualWarning({
        guild: issuer.guild,
        target,
        result,
        settings,
        reason,
      });
      return { ok: true, result };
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
   * @param {object} [options.logData] extra fields for the moderation log embed
   */
  static async punish(guild, user, action, { duration, reason, moderator, logData } = {}) {
    if (!guild || !user) return null;

    const issuer = moderator?.guild ? moderator : guild.members.me;
    if (!issuer) return "BOT_MISSING";

    const act = String(action || "").toUpperCase();
    const targetMember = await guild.members.fetch(user.id).catch(() => null);

    const botIsIssuer = guild.members.me && issuer.id === guild.members.me.id;
    if (targetMember && !memberInteract(issuer, targetMember)) {
      return botIsIssuer ? "BOT_PERM" : "MEMBER_PERM";
    }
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
          if (!guild.members.me.permissions.has("ManageRoles")) return "BOT_PERM";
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

        case "SOFTBAN": {
          if (!targetMember) return "NOT_MEMBER";
          if (!guild.members.me.permissions.has("BanMembers")) return "BOT_PERM";
          await stripMemberRoles(targetMember);
          await notifyTarget(user, { guild, action: "softban", reason });
          await targetMember.ban({ deleteMessageDays: 7, reason });
          await guild.members.unban(user.id, reason).catch(() => {});
          break;
        }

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

      // The moderation action already succeeded; a logging failure must not make
      // callers treat the punishment as failed (or re-apply it on the next warning).
      return (await logModeration(issuer, user, reason, act, logData)) || true;
    } catch (ex) {
      error("punish", ex);
      return null;
    }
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
