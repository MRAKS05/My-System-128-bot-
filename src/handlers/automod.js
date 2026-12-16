const { EmbedBuilder } = require("discord.js");
const { containsLink, containsDiscordInvite } = require("@helpers/Utils");
const { getMember } = require("@schemas/Member");
const { addModAction } = require("@helpers/ModUtils");
const { AUTOMOD } = require("@root/config");
const { addAutoModLogToDb } = require("@schemas/AutomodLogs");
const { sendLog } = require("@helpers/LogUtils");
const { hasModRole } = require("@helpers/ModRoles");

const antispamCache = new Map();
const duplicateCache = new Map();
const MESSAGE_SPAM_THRESHOLD = 3000;
const DUPLICATE_WINDOW = 60 * 1000;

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
  },
  10 * 60 * 1000
);

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Extract the hostname from a URL
 * @param {string} url
 */
const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

/**
 * Check if the message needs to be moderated and has required permissions
 * @param {import('discord.js').Message} message
 */
const shouldModerate = (message, settings) => {
  const { member, guild, channel } = message;

  // Ignore if bot cannot delete channel messages
  if (!channel.permissionsFor(guild.members.me)?.has("ManageMessages")) return false;

  // Ignore configured moderator roles
  if (hasModRole(member, settings)) return false;

  // Ignore Possible Guild Moderators
  if (member.permissions.has(["KickMembers", "BanMembers", "ManageGuild"])) return false;

  // Ignore Possible Channel Moderators
  if (channel.permissionsFor(message.member).has("ManageMessages")) return false;
  return true;
};

/**
 * Perform moderation on the message
 * @param {import('discord.js').Message} message
 * @param {object} settings
 */
async function performAutomod(message, settings) {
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
  if (mentions.members.size > automod.max_mentions) {
    fields.push({ name: "Mentions", value: `${mentions.members.size}/${automod.max_mentions}`, inline: true });
    // strikesTotal += mentions.members.size - automod.max_mentions;
    strikesTotal += 1;
  }

  // Maxrole mentions
  if (mentions.roles.size > automod.max_role_mentions) {
    fields.push({ name: "RoleMentions", value: `${mentions.roles.size}/${automod.max_role_mentions}`, inline: true });
    // strikesTotal += mentions.roles.size - automod.max_role_mentions;
    strikesTotal += 1;
  }

  if (automod.anti_massmention > 0) {
    // check everyone mention
    if (mentions.everyone) {
      fields.push({ name: "Everyone Mention", value: "✓", inline: true });
      strikesTotal += 1;
    }

    // check user/role mentions
    if (mentions.users.size + mentions.roles.size > automod.anti_massmention) {
      fields.push({
        name: "User/Role Mentions",
        value: `${mentions.users.size + mentions.roles.size}/${automod.anti_massmention}`,
        inline: true,
      });
      // strikesTotal += mentions.users.size + mentions.roles.size - automod.anti_massmention;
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
    const hit = automod.badwords
      .map((word) => (word || "").trim().toLowerCase())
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
  if (automod.duplicates && content) {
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

  // Anti links
  if (automod.anti_links) {
    const links = content.match(/https?:\/\/[^\s]+/gi) || [];
    const allowedLinks = (automod.allowed_links || [])
      .map((entry) => entry.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0])
      .filter(Boolean);

    const blocked = links.filter((link) => {
      const host = hostOf(link);
      return !host || !allowedLinks.some((allowed) => host === allowed || host.endsWith("." + allowed));
    });

    if (blocked.length || (links.length === 0 && containsLink(content))) {
      fields.push({ name: "Links Found", value: "✓", inline: true });
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  // Anti Spam
  if (!automod.anti_links && automod.anti_spam) {
    if (containsLink(content)) {
      const key = author.id + "|" + message.guildId;
      if (antispamCache.has(key)) {
        let antispamInfo = antispamCache.get(key);
        if (
          antispamInfo.channelId !== message.channelId &&
          antispamInfo.content === content &&
          Date.now() - antispamInfo.timestamp < MESSAGE_SPAM_THRESHOLD
        ) {
          fields.push({ name: "AntiSpam Detection", value: "✓", inline: true });
          shouldDelete = true;
          strikesTotal += 1;
        }
      } else {
        let antispamInfo = {
          channelId: message.channelId,
          content,
          timestamp: Date.now(),
        };
        antispamCache.set(key, antispamInfo);
      }
    }
  }

  // Anti Invites
  if (!automod.anti_links && automod.anti_invites) {
    if (containsDiscordInvite(content)) {
      fields.push({ name: "Discord Invites", value: "✓", inline: true });
      shouldDelete = true;
      strikesTotal += 1;
    }
  }

  // delete message if deletable
  if (shouldDelete && message.deletable) {
    message
      .delete()
      .then(() => channel.safeSend("> Auto-Moderation! Message deleted", 5))
      .catch(() => {});
  }

  if (strikesTotal > 0) {
    // add strikes to member
    const memberDb = await getMember(guild.id, author.id);
    memberDb.strikes += strikesTotal;

    // log to db
    const reason = fields.map((field) => field.name + ": " + field.value).join("\n");
    addAutoModLogToDb(member, content, reason, strikesTotal).catch(() => {});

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
        `You have received ${strikesTotal} strikes!\n\n` +
          `**Guild:** ${guild.name}\n` +
          `**Total Strikes:** ${memberDb.strikes} out of ${automod.strikes}`
      );

    author.send({ embeds: [strikeEmbed] }).catch((ex) => {});

    // check if max strikes are received
    if (memberDb.strikes >= automod.strikes) {
      // Reset Strikes
      memberDb.strikes = 0;

      // Add Moderation Action
      await addModAction(guild.members.me, member, "Automod: Max strikes received", automod.action).catch(() => {});
    }

    await memberDb.save();
  }
}

module.exports = {
  performAutomod,
};
