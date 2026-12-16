const { EmbedBuilder } = require("discord.js");
const { containsLink, containsDiscordInvite } = require("@helpers/Utils");
const { getMember } = require("@schemas/Member");
const ModUtils = require("@helpers/ModUtils");
const { AUTOMOD } = require("@root/config");
const { addAutoModLogToDb } = require("@schemas/AutomodLogs");
const { sendLog } = require("@helpers/LogUtils");
const { hasModRole } = require("@helpers/ModRoles");
const ThreatLists = require("@helpers/ThreatLists");
const { splitCommaList, normalizeDomain } = require("@helpers/AutomodParsing");

const antispamCache = new Map();
const duplicateCache = new Map();
const floodCache = new Map();
const automodDeletedMessages = new Set();
const MESSAGE_SPAM_THRESHOLD = 3000;
const DUPLICATE_WINDOW = 60 * 1000;
const FLOOD_MESSAGE_LIMIT = 5;
const FLOOD_WINDOW = 3000;

// Cleanup the cache
setInterval(
  () => {
    antispamCache.forEach((value, key) => {
      if (Date.now() - value.timestamp > MESSAGE_SPAM_THRESHOLD) {
        antispamCache.delete(key);
      }
    });
    duplicateCache.forEach((value, key) => {
      if (Date.now() - value.timestamp > DUPLICATE_WINDOW) {
        duplicateCache.delete(key);
      }
    });
    floodCache.forEach((value, key) => {
      const recent = value.filter((timestamp) => Date.now() - timestamp <= FLOOD_WINDOW);
      if (recent.length) floodCache.set(key, recent);
      else floodCache.delete(key);
    });
  },
  10 * 60 * 1000
);

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Check if the message needs to be moderated and has required permissions
 * @param {import('discord.js').Message} message
 */
const shouldModerate = (message, settings) => {
  const { member, guild, channel } = message;
  if (!member) return false;

  // Ignore if bot cannot delete channel messages
  if (!channel.permissionsFor(guild.members.me)?.has("ManageMessages")) return false;

  // Ignore configured moderator roles
  if (hasModRole(member, settings)) return false;

  // Ignore Possible Guild Moderators
  if (member.permissions?.has(["KickMembers", "BanMembers", "ManageGuild"])) return false;

  // Ignore Possible Channel Moderators
  if (channel.permissionsFor(member)?.has("ManageMessages")) return false;
  return true;
};

const markAutomodDeleted = (messageId) => {
  automodDeletedMessages.add(messageId);
  setTimeout(() => automodDeletedMessages.delete(messageId), 15 * 1000).unref?.();
};

const consumeAutomodDeleted = (messageId) => {
  if (!automodDeletedMessages.has(messageId)) return false;
  automodDeletedMessages.delete(messageId);
  return true;
};

/**
 * Perform moderation on the message
 * @param {import('discord.js').Message} message
 * @param {object} settings
 */
async function performAutomod(message, settings, { isEdit = false } = {}) {
  const { automod } = settings;

  if ((automod.wh_channels || []).includes(message.channelId)) return;
  if ((automod.ignored_channels || []).includes(message.channelId)) return;
  if (message.channel.parentId && (automod.ignored_channels || []).includes(message.channel.parentId)) return;
  if (
    (automod.ignored_roles || []).some((roleId) => message.member?.roles?.cache?.has(roleId))
  ) {
    return;
  }
  if (!automod.debug && !shouldModerate(message, settings)) return;

  const { channel, member, guild, content, author, mentions } = message;

  let shouldDelete = false;
  let strikesTotal = 0;

  const fields = [];

  // Max mentions
  if (automod.max_mentions > 0 && mentions.users.size > automod.max_mentions) {
    fields.push({ name: "Mentions", value: `${mentions.users.size}/${automod.max_mentions}`, inline: true });
    shouldDelete = true;
    strikesTotal += 1;
  }

  // Maxrole mentions
  if (automod.max_role_mentions > 0 && mentions.roles.size > automod.max_role_mentions) {
    fields.push({ name: "RoleMentions", value: `${mentions.roles.size}/${automod.max_role_mentions}`, inline: true });
    shouldDelete = true;
    strikesTotal += 1;
  }

  // Protected roles that must not be mentioned
  const protectedRoles = automod.protected_roles || [];
  if (protectedRoles.length && mentions.roles?.size) {
    const hitRoles = protectedRoles.filter((roleId) => mentions.roles.has(roleId));
    if (hitRoles.length) {
      fields.push({
        name: "Protected Role Mention",
        value: hitRoles.map((roleId) => `<@&${roleId}>`).join(", ").slice(0, 1024),
        inline: true,
      });
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  if (automod.anti_massmention > 0) {
    // check everyone mention
    if (mentions.everyone) {
      fields.push({ name: "Everyone Mention", value: "✓", inline: true });
      shouldDelete = true;
      strikesTotal += 1;
    }

    // check user/role mentions
    if (mentions.users.size + mentions.roles.size > automod.anti_massmention) {
      fields.push({
        name: "User/Role Mentions",
        value: `${mentions.users.size + mentions.roles.size}/${automod.anti_massmention}`,
        inline: true,
      });
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  // Max Lines
  if (automod.max_lines > 0) {
    const count = content.split("\n").length;
    if (count > automod.max_lines) {
      fields.push({ name: "New Lines", value: `${count}/${automod.max_lines}`, inline: true });
      shouldDelete = true;
      // strikesTotal += Math.ceil((count - automod.max_lines) / automod.max_lines);
      strikesTotal += 1;
    }
  }

  // Bad words
  if (automod.badwords?.length && content) {
    const text = content.toLowerCase();
    const words = [...new Set(splitCommaList(automod.badwords).map((word) => word.toLowerCase()))];
    const hit = words
      .filter(Boolean)
      .find((word) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(word)}([^\\p{L}\\p{N}]|$)`, "iu").test(text));

    if (hit) {
      fields.push({ name: "Bad Word", value: `\`${hit}\``, inline: true });
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  // Excessive caps
  if (automod.caps && content.length >= 20) {
    const letters = content.match(/[A-Za-z]/g) || [];
    const uppercase = content.match(/[A-Z]/g) || [];
    if (letters.length && uppercase.length / letters.length >= 0.7) {
      fields.push({ name: "Excessive Caps", value: `${Math.round((uppercase.length / letters.length) * 100)}%`, inline: true });
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  // Zalgo text
  if (automod.zalgo && content.length > 10) {
    const marks = (content.match(/\p{M}/gu) || []).length;
    if (marks / content.length > 0.3) {
      fields.push({ name: "Zalgo Text", value: "✓", inline: true });
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  // Duplicate messages
  if (automod.duplicates && content && !isEdit) {
    const key = author.id + "|" + guild.id;
    const normalized = content.toLowerCase().trim();
    const previous = duplicateCache.get(key);
    if (previous && previous.content === normalized && Date.now() - previous.timestamp <= DUPLICATE_WINDOW) {
      fields.push({ name: "Duplicate Message", value: "✓", inline: true });
      shouldDelete = true;
      strikesTotal += 1;
    }
    duplicateCache.set(key, { content: normalized, timestamp: Date.now() });
  }

  // Anti Attachments
  if (automod.anti_attachments) {
    if (message.attachments.size > 0) {
      fields.push({ name: "Attachments Found", value: "✓", inline: true });
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  // Anti links (threat lists + strict allow-list at high sensitivity)
  if (automod.anti_links && content) {
    const allowedLinks = splitCommaList(automod.allowed_links)
      .map((entry) => normalizeDomain(entry))
      .filter(Boolean);
    const isAllowedHost = (host) => allowedLinks.some((allowed) => host === allowed || host.endsWith("." + allowed));

    const domains = ThreatLists.extractDomains(content).filter((host) => !isAllowedHost(host));
    if (domains.length) {
      const sensitivity = ["low", "medium", "high"].includes(automod.link_sensitivity)
        ? automod.link_sensitivity
        : "medium";
      const blocked = [];
      for (const domain of domains.slice(0, 10)) {
        const verdict = await ThreatLists.checkDomain(domain, sensitivity).catch(() => ({ malicious: false }));
        if (verdict.malicious) blocked.push(`\`${domain}\` (${verdict.reason || verdict.source})`);
        else if (sensitivity === "high") blocked.push(`\`${domain}\` (not in allowed domains)`);
      }
      if (blocked.length) {
        fields.push({ name: "Blocked Link", value: blocked.join(", ").slice(0, 1024), inline: true });
        shouldDelete = true;
        strikesTotal += 1;
      }
    }
  }

  // Anti Spam
  if (automod.anti_spam) {
    let spamDetected = false;

    // Flood detection: too many messages in a short window
    if (!isEdit) {
      const floodKey = author.id + "|" + message.guildId;
      const now = Date.now();
      const recent = (floodCache.get(floodKey) || []).filter((timestamp) => now - timestamp <= FLOOD_WINDOW);
      recent.push(now);
      floodCache.set(floodKey, recent);
      if (recent.length > FLOOD_MESSAGE_LIMIT) {
        fields.push({ name: "Message Flood", value: `${recent.length}/${FLOOD_MESSAGE_LIMIT} in 3s`, inline: true });
        spamDetected = true;
      }
    }

    // Repeated link spammed across multiple channels
    if (containsLink(content)) {
      const key = author.id + "|" + message.guildId;
      if (antispamCache.has(key)) {
        const antispamInfo = antispamCache.get(key);
        if (
          antispamInfo.channelId !== message.channelId &&
          antispamInfo.content === content &&
          Date.now() - antispamInfo.timestamp < MESSAGE_SPAM_THRESHOLD
        ) {
          fields.push({ name: "AntiSpam Detection", value: "✓", inline: true });
          spamDetected = true;
        }
      } else {
        antispamCache.set(key, {
          channelId: message.channelId,
          content,
          timestamp: Date.now(),
        });
      }
    }

    if (spamDetected) {
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  // Anti Invites
  if (automod.anti_invites) {
    if (containsDiscordInvite(content)) {
      fields.push({ name: "Discord Invites", value: "✓", inline: true });
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  // delete message if deletable
  if (shouldDelete && message.deletable) {
    markAutomodDeleted(message.id);
    message
      .delete()
      .then(() => channel.safeSend("> Auto-Moderation! Message deleted", 5))
      .catch(() => {});
  }

  if (strikesTotal > 0) {
    // add warnings to member (shared pool with manual /warn)
    const memberDb = await getMember(guild.id, author.id);
    memberDb.warnings = (memberDb.warnings || 0) + strikesTotal;
    const totalWarnings = memberDb.warnings;
    const maxWarnings = Number(settings.max_warn?.limit ?? automod.strikes ?? 10);
    const targetMember = member || (await guild.members.fetch(author.id).catch(() => null));

    // log to db
    const reason = fields.map((field) => field.name + ": " + field.value).join("\n");
    addAutoModLogToDb(targetMember || { guild, id: author.id }, content, reason, strikesTotal).catch(() => {});

    // send automod log
    if (settings.modlog_channel) {
      const logEmbed = new EmbedBuilder()
        .setAuthor({ name: "Auto Moderation" })
        .setThumbnail(author.displayAvatarURL())
        .setColor(AUTOMOD.LOG_EMBED)
        .addFields(fields)
        .setDescription(`**Channel:** ${channel.toString()}\n**Content:**\n${content}`)
        .setFooter({
          text: `By ${author.username} | ${author.id}`,
          iconURL: author.avatarURL(),
        });

      await sendLog(guild, settings.modlog_channel, { embeds: [logEmbed] });
    }

    // DM strike details
    const strikeEmbed = new EmbedBuilder()
      .setColor(AUTOMOD.DM_EMBED)
      .setThumbnail(guild.iconURL())
      .setAuthor({ name: "Auto Moderation" })
      .addFields(fields)
      .setDescription(
        `You have received ${strikesTotal} warning${strikesTotal === 1 ? "" : "s"}!\n\n` +
          `**Guild:** ${guild.name}\n` +
          `**Total Warnings:** ${totalWarnings} out of ${maxWarnings}`
      );

    author.send({ embeds: [strikeEmbed] }).catch((ex) => {});

    // shared warning action pipeline (same as manual warnings)
    await ModUtils.applyWarningAction(
      guild,
      targetMember || author,
      memberDb,
      settings,
      "Automod: Max warnings reached"
    ).catch(() => {});

    await memberDb.save();
  }
}

module.exports = {
  performAutomod,
  consumeAutomodDeleted,
};
