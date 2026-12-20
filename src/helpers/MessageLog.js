const { EMBED_COLORS } = require("@root/config");
const { getSettings } = require("@schemas/Guild");
const { accentCard, buildV2Payload } = require("@helpers/Cards");
const { sendLog } = require("@helpers/LogUtils");

function ensureMessageLog(settings) {
  if (!settings.message_log) settings.message_log = { mode: "BOTH" };
  if (!settings.message_log.mode) settings.message_log.mode = "BOTH";
  return settings.message_log;
}

/**
 * Adopt a legacy msglog_channels channel if needed (never the mod-log channel)
 * @param {import("discord.js").Guild} guild
 * @param {object} settings
 */
async function migrateMessageLogSettings(guild, settings) {
  const ml = ensureMessageLog(settings);
  if (ml.channel_id) return { migrated: false, channelId: null, channel: ml.channel_id };
  const legacy = Array.isArray(settings.msglog_channels) ? settings.msglog_channels : [];
  const me = guild?.members?.me;
  for (const id of legacy) {
    if (!id || id === settings.modlog_channel) continue;
    const channel = guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
    if (!channel || !channel.isTextBased()) continue;
    const perms = me ? channel.permissionsFor(me) : null;
    if (perms && !perms.has(["ViewChannel", "ReadMessageHistory", "SendMessages"])) continue;
    ml.channel_id = id;
    if (!ml.mode) ml.mode = "BOTH";
    settings.msglog_channels = [];
    await settings.save();
    return { migrated: true, channelId: id, channel };
  }
  return { migrated: false, channelId: null, channel: ml.channel_id };
}

function getLogConfig(settings) {
  const channelId = settings?.message_log?.channel_id;
  if (!channelId) return null;
  if (settings.modlog_channel && channelId === settings.modlog_channel) return null;
  const mode = ["TEXT", "ATTACHMENTS", "BOTH"].includes(settings.message_log?.mode)
    ? settings.message_log.mode
    : "BOTH";
  return { channelId, mode };
}

function isIgnoredSource(settings, channelId, sourceChannelId) {
  if (!channelId || !sourceChannelId) return true;
  if (sourceChannelId === channelId) return true;
  if (settings.modlog_channel && sourceChannelId === settings.modlog_channel) return true;
  return false;
}

function truncate(text, max = 800) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function quoteBlock(text, max = 800) {
  const value = truncate(text, max).trim();
  if (!value) return "> *(no text content)*";
  return value
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join("\n");
}

function humanSize(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "unknown size";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function attachmentList(attachments) {
  if (!attachments) return [];
  if (typeof attachments.values === "function") return [...attachments.values()];
  if (Array.isArray(attachments)) return attachments;
  return [];
}

/**
 * Discord GIF-picker GIFs are embeds, not attachments — surface them as external media metadata
 * @param {import("discord.js").Message|import("discord.js").PartialMessage} message
 */
function gifEmbedAttachments(message) {
  const embeds = Array.isArray(message?.embeds) ? message.embeds : [];
  const list = [];
  const seen = new Set();
  for (const embed of embeds) {
    if (!embed) continue;
    const provider = String(embed.provider?.name || "").toLowerCase();
    const pageUrl = embed.url || "";
    const mediaUrl = embed.video?.url || embed.image?.url || "";
    const link = mediaUrl || pageUrl;
    if (!link) continue;
    const isGif =
      embed.type === "gifv" ||
      provider.includes("tenor") ||
      provider.includes("giphy") ||
      provider.includes("klipy") ||
      /\.gif(\?|$)/i.test(pageUrl) ||
      /\.gif(\?|$)/i.test(mediaUrl);
    if (!isGif || seen.has(link)) continue;
    seen.add(link);
    list.push({
      id: `gif:${link.slice(-24)}`,
      name: embed.title || "GIF",
      size: null,
      contentType: "image/gif",
      url: link,
      external: true,
    });
  }
  return list;
}

function collectAttachments(message) {
  const attachments = attachmentList(message?.attachments);
  const existingUrls = new Set(attachments.map((attachment) => attachment.url));
  const gifs = gifEmbedAttachments(message).filter((gif) => !existingUrls.has(gif.url));
  return [...attachments, ...gifs];
}

function escapeMarkdown(text) {
  return String(text || "attachment").replace(/([[\]()])/g, "\\$1");
}

function formatAttachmentLine(attachment) {
  const name = escapeMarkdown(attachment.name || "attachment");
  const type = attachment.contentType || "unknown type";
  if (attachment.external) return `• [${name}](${attachment.url}) — linked GIF · ${type}`;
  const size = humanSize(attachment.size);
  return `• [${name}](${attachment.url}) — ${size} · ${type}`;
}

function formatAttachments(attachments, limit = 10) {
  const list = attachmentList(attachments).slice(0, limit);
  if (!list.length) return "";
  return list.map(formatAttachmentLine).join("\n");
}

function formatAttachmentsCompact(attachments, limit = 3) {
  const all = attachmentList(attachments);
  const list = all.slice(0, limit);
  if (!list.length) return "no attachments";
  const parts = list.map((attachment) => {
    const name = escapeMarkdown(attachment.name || "attachment");
    if (attachment.external) return `[${name}](${attachment.url}) (GIF, ${attachment.contentType || "image/gif"})`;
    return `[${name}](${attachment.url}) (${humanSize(attachment.size)}, ${attachment.contentType || "unknown type"})`;
  });
  const extra = all.length - list.length;
  return `${parts.join(", ")}${extra > 0 ? ` (+${extra} more)` : ""}`;
}

function attachmentSignature(attachments) {
  return attachmentList(attachments)
    .map((attachment) =>
      attachment.external
        ? `external:${attachment.url}`
        : `${attachment.id}:${attachment.size}:${attachment.name || ""}`
    )
    .sort()
    .join("|");
}

function authorAvatar(message) {
  try {
    return message.author?.displayAvatarURL?.({ extension: "png", size: 64 }) || undefined;
  } catch {
    return undefined;
  }
}

function timestampFooter(label, timestamp) {
  const seconds = Math.floor(new Date(timestamp || Date.now()).getTime() / 1000);
  return `SYSTEM 128 // MESSAGE LOG · ${label} · <t:${seconds}:f>`;
}

function metaBlock(message, { uncached = false } = {}) {
  const lines = [];
  if (uncached || !message.author) {
    lines.push("**Author:** unknown (message was not cached)");
  } else {
    const author = message.author;
    lines.push(`**Author:** ${author} \`${author.tag}${author.bot ? " [BOT]" : ""}\``);
  }
  const channelId = message.channelId || message.channel?.id;
  lines.push(`**Channel:** ${channelId ? `<#${channelId}>` : "unknown"}`);
  lines.push(`**Message ID:** \`${message.id}\``);
  return lines.join("\n");
}

/**
 * Log a deleted message
 * @param {import("discord.js").Message|import("discord.js").PartialMessage} message
 */
async function logMessageDelete(message) {
  if (!message?.guild) return;
  const settings = await getSettings(message.guild);
  const config = getLogConfig(settings);
  if (!config) return;
  const channelId = message.channelId || message.channel?.id;
  if (isIgnoredSource(settings, config.channelId, channelId)) return;

  const uncached = Boolean(message.partial) || !message.author;
  const attachments = collectAttachments(message);
  const hasText = Boolean(String(message.content || "").trim());
  const hasAttachments = attachments.length > 0;
  const mode = config.mode;
  const body = [metaBlock(message, { uncached })];

  if (uncached) {
    body.push("**Content**\n> Content unavailable (message was not cached).");
  } else if (mode === "TEXT") {
    if (!hasText) return;
    body.push(`**Content**\n${quoteBlock(message.content, 1200)}`);
  } else if (mode === "ATTACHMENTS") {
    if (!hasAttachments) return;
    body.push(`**Attachments**\n${formatAttachments(attachments)}`);
  } else {
    if (!hasText && !hasAttachments) {
      body.push("**Content**\n> *(no text content or attachments)*");
    } else {
      if (hasText) body.push(`**Content**\n${quoteBlock(message.content, 1200)}`);
      if (hasAttachments) body.push(`**Attachments**\n${formatAttachments(attachments)}`);
    }
  }

  const card = accentCard({
    accent: EMBED_COLORS.ERROR,
    eyebrow: "SYSTEM 128 // MESSAGE LOG",
    heading: "Message deleted",
    body,
    thumbnail: authorAvatar(message),
    footer: timestampFooter("deleted", Date.now()),
  });
  await sendLog(message.guild, config.channelId, buildV2Payload([card]));
}

/**
 * Log an edited message
 * @param {import("discord.js").Message|import("discord.js").PartialMessage} oldMessage
 * @param {import("discord.js").Message|import("discord.js").PartialMessage} newMessage
 */
async function logMessageUpdate(oldMessage, newMessage) {
  if (!newMessage?.guild) return;
  const message = newMessage.partial ? await newMessage.fetch().catch(() => newMessage) : newMessage;
  if (!message?.guild) return;

  const settings = await getSettings(message.guild);
  const config = getLogConfig(settings);
  if (!config) return;
  const channelId = message.channelId || message.channel?.id;
  if (isIgnoredSource(settings, config.channelId, channelId)) return;

  const oldAvailable = Boolean(oldMessage) && !oldMessage.partial && Boolean(oldMessage.author);
  const beforeText = oldAvailable ? String(oldMessage.content || "") : null;
  const afterText = String(message.content || "");
  const beforeAttachments = oldAvailable ? collectAttachments(oldMessage) : null;
  const afterAttachments = collectAttachments(message);

  const textChanged = oldAvailable ? beforeText !== afterText : Boolean(afterText.trim());
  const attachmentsChanged = oldAvailable
    ? attachmentSignature(beforeAttachments) !== attachmentSignature(afterAttachments)
    : afterAttachments.length > 0;

  const mode = config.mode;
  const body = [metaBlock(message)];

  if (mode === "TEXT") {
    if (!textChanged) return;
    if (!oldAvailable && !afterText.trim()) return;
    if (!oldAvailable) {
      body.push("**Before**\n> Before unavailable (message was not cached).");
      body.push(`**After**\n${quoteBlock(afterText, 900)}`);
    } else {
      if (beforeText === afterText) return;
      body.push(`**Before**\n${quoteBlock(beforeText, 700)}`);
      body.push(`**After**\n${quoteBlock(afterText, 700)}`);
    }
  } else if (mode === "ATTACHMENTS") {
    if (!attachmentsChanged) return;
    if (!oldAvailable) {
      body.push("**Attachments before**\n> Before unavailable (message was not cached).");
      body.push(`**Attachments after**\n${formatAttachments(afterAttachments)}`);
    } else {
      body.push(`**Attachments before**\n${formatAttachments(beforeAttachments) || "> None"}`);
      body.push(`**Attachments after**\n${formatAttachments(afterAttachments) || "> None"}`);
    }
  } else {
    if (!textChanged && !attachmentsChanged) return;
    if (!oldAvailable) {
      if (textChanged) {
        body.push("**Before**\n> Before unavailable (message was not cached).");
        body.push(`**After**\n${quoteBlock(afterText, 800)}`);
      }
      if (attachmentsChanged) {
        body.push("**Attachments before**\n> Before unavailable (message was not cached).");
        body.push(`**Attachments after**\n${formatAttachments(afterAttachments)}`);
      }
    } else {
      if (textChanged) {
        body.push(`**Before**\n${quoteBlock(beforeText, 650)}`);
        body.push(`**After**\n${quoteBlock(afterText, 650)}`);
      }
      if (attachmentsChanged) {
        body.push(`**Attachments before**\n${formatAttachments(beforeAttachments) || "> None"}`);
        body.push(`**Attachments after**\n${formatAttachments(afterAttachments) || "> None"}`);
      }
    }
  }

  const card = accentCard({
    accent: EMBED_COLORS.WARNING,
    eyebrow: "SYSTEM 128 // MESSAGE LOG",
    heading: "Message edited",
    body,
    thumbnail: authorAvatar(message),
    footer: timestampFooter("edited", Date.now()),
  });
  await sendLog(message.guild, config.channelId, buildV2Payload([card]));
}

/**
 * Log a bulk deletion as one compact summary card
 * @param {import("discord.js").Collection<string, import("discord.js").Message|import("discord.js").PartialMessage>} messages
 * @param {import("discord.js").GuildBasedChannel} channel
 */
async function logMessageDeleteBulk(messages, channel) {
  if (!channel?.guild) return;
  const settings = await getSettings(channel.guild);
  const config = getLogConfig(settings);
  if (!config) return;
  if (isIgnoredSource(settings, config.channelId, channel.id)) return;

  const all = typeof messages?.values === "function" ? [...messages.values()] : [];
  if (all.length === 0) return;

  const mode = config.mode;
  const maxEntries = 15;
  const lines = [];
  let matched = 0;
  let omitted = 0;

  for (const message of all) {
    const uncached = Boolean(message.partial) || !message.author;
    const text = String(message.content || "").trim();
    const attachments = collectAttachments(message);
    const hasText = Boolean(text);
    const hasAttachments = attachments.length > 0;

    if (uncached) {
      if (mode === "ATTACHMENTS") continue;
      matched += 1;
      if (lines.length >= maxEntries) {
        omitted += 1;
        continue;
      }
      lines.push(`> **Unknown (not cached):** message \`${message.id}\` — content unavailable`);
      continue;
    }

    if (mode === "TEXT" && !hasText) continue;
    if (mode === "ATTACHMENTS" && !hasAttachments) continue;
    if (mode === "BOTH" && !hasText && !hasAttachments) continue;

    matched += 1;
    if (lines.length >= maxEntries) {
      omitted += 1;
      continue;
    }

    const author = String(message.author || "Unknown");
    if (mode === "TEXT") {
      lines.push(`> **${author}:** ${truncate(text.replace(/\r?\n/g, " "), 160)}`);
    } else if (mode === "ATTACHMENTS") {
      lines.push(`> **${author}:** ${formatAttachmentsCompact(attachments)}`);
    } else {
      const textPart = hasText ? truncate(text.replace(/\r?\n/g, " "), 120) : "*no text*";
      const attachPart = hasAttachments ? ` — ${formatAttachmentsCompact(attachments)}` : "";
      lines.push(`> **${author}:** ${textPart}${attachPart}`);
    }
  }

  if (matched === 0) return;

  const body = [
    `**Channel:** ${channel.toString()} \`${channel.id}\``,
    `**Matched:** ${matched} of ${all.length} deleted message(s)`,
    `**Deleted messages**\n${lines.join("\n")}${omitted > 0 ? `\n> …and ${omitted} more not shown` : ""}`,
  ];

  const card = accentCard({
    accent: "#6B7280",
    eyebrow: "SYSTEM 128 // MESSAGE LOG",
    heading: "Bulk messages deleted",
    body,
    footer: timestampFooter("bulk deleted", Date.now()),
  });
  await sendLog(channel.guild, config.channelId, buildV2Payload([card]));
}

module.exports = {
  ensureMessageLog,
  migrateMessageLogSettings,
  getLogConfig,
  logMessageDelete,
  logMessageUpdate,
  logMessageDeleteBulk,
};
