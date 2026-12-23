const { ChannelType } = require("discord.js");
const { hasModRole } = require("@helpers/ModRoles");
const { markBotDeleted } = require("@helpers/BotDeleted");

const RULE_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement].filter(
  (type) => type !== undefined
);

const MEDIA_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif|heic|heif|mp4|m4v|mov|webm|mkv|avi)$/i;

const NOTICE_TTL_SECONDS = 5;
const NOTICE_COOLDOWN_MS = 30 * 1000;
const noticeCooldown = new Map();

const FILE_SUFFIXES = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "svg",
  "avif",
  "heic",
  "heif",
  "mp4",
  "m4v",
  "mov",
  "webm",
  "mkv",
  "avi",
  "wav",
  "mp3",
  "ogg",
  "flac",
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "txt",
  "csv",
  "json",
  "js",
  "ts",
  "exe",
  "dll",
  "apk",
  "rar",
  "7z",
  "tar",
  "gz",
  "iso",
  "zip",
]);

// Common generic TLDs for scheme-less domains. Two-letter TLDs are always accepted.
const BARE_TLDS = new Set([
  "com",
  "org",
  "net",
  "edu",
  "gov",
  "mil",
  "int",
  "info",
  "biz",
  "name",
  "pro",
  "aero",
  "coop",
  "museum",
  "mobi",
  "asia",
  "jobs",
  "tel",
  "travel",
  "email",
  "support",
  "help",
  "page",
  "zone",
  "center",
  "city",
  "country",
  "global",
  "group",
  "team",
  "works",
  "tools",
  "watch",
  "video",
  "audio",
  "radio",
  "photo",
  "photos",
  "pics",
  "band",
  "show",
  "events",
  "style",
  "fashion",
  "beauty",
  "fit",
  "health",
  "care",
  "clinic",
  "pet",
  "dog",
  "cat",
  "farm",
  "garden",
  "home",
  "house",
  "estate",
  "build",
  "repair",
  "plumbing",
  "cleaning",
  "kitchen",
  "recipes",
  "food",
  "cafe",
  "bar",
  "pub",
  "beer",
  "wine",
  "coffee",
  "pizza",
  "menu",
  "tours",
  "flights",
  "hotel",
  "vacation",
  "holidays",
  "tickets",
  "wedding",
  "gifts",
  "flowers",
  "jewelry",
  "shoes",
  "clothing",
  "shopping",
  "deals",
  "sale",
  "discount",
  "coupons",
  "book",
  "books",
  "read",
  "school",
  "university",
  "education",
  "academy",
  "courses",
  "training",
  "coach",
  "degree",
  "science",
  "engineering",
  "software",
  "computer",
  "technology",
  "code",
  "codes",
  "run",
  "fyi",
  "how",
  "new",
  "now",
  "one",
  "plus",
  "red",
  "blue",
  "gold",
  "best",
  "love",
  "xyz",
  "online",
  "site",
  "store",
  "shop",
  "app",
  "dev",
  "ai",
  "link",
  "live",
  "club",
  "top",
  "vip",
  "win",
  "bid",
  "icu",
  "fun",
  "space",
  "website",
  "tech",
  "world",
  "today",
  "life",
  "news",
  "blog",
  "wiki",
  "cloud",
  "host",
  "press",
  "download",
  "stream",
  "racing",
  "review",
  "party",
  "date",
  "trade",
  "web",
  "network",
  "systems",
  "solutions",
  "services",
  "agency",
  "digital",
  "media",
  "studio",
  "design",
  "art",
  "social",
  "community",
  "chat",
  "forum",
  "games",
  "game",
  "finance",
  "capital",
  "money",
  "market",
  "adult",
  "porn",
  "sex",
  "sexy",
  "cam",
  "cams",
  "dating",
  "singles",
  "tube",
  "zoo",
  "ink",
  "example",
]);

const COPY = {
  eyebrow: "SYSTEM 128 // CHANNEL PROTOCOL",
  panelFooter: "SYSTEM 128 // PROTOCOL CONTROL",
  stickyFooter: "SYSTEM 128 // PROTOCOL STICKY",
  notices: {
    media_required:
      "`SYSTEM 128 // CHANNEL PROTOCOL` — transmission purged. **Media gate:** attach an image, video or GIF. Captions survive; text-only does not.",
    unsupported_attachment:
      "`SYSTEM 128 // CHANNEL PROTOCOL` — transmission purged. **Attachment rejected:** only image, video or GIF files clear this channel.",
    link_in_media:
      "`SYSTEM 128 // CHANNEL PROTOCOL` — transmission purged. **Link rejected:** media only — upload the file itself, not a route to it.",
    links_forbidden:
      "`SYSTEM 128 // CHANNEL PROTOCOL` — transmission purged. **Link rejected:** this channel runs link-free. Plain text still clears.",
  },
  errors: {
    unsupportedChannel:
      "`SYSTEM 128 // PROTOCOL ERROR` — target must be a server text or announcement channel, not a thread or forum.",
    channelNotFound: (query) =>
      `\`SYSTEM 128 // PROTOCOL ERROR\` — no channel matched \`${String(query || "").slice(0, 80)}\`.`,
    missingBotPerms: (channelId, missing) =>
      `\`SYSTEM 128 // PROTOCOL BLOCKED\` — I lack ${(missing || [])
        .map((perm) => `\`${perm}\``)
        .join(", ")} in <#${channelId}>. Grant clearance and retry.`,
    noManage: "`SYSTEM 128 // ACCESS DENIED` — Manage Server is required to operate this protocol panel.",
    roleMissing: (missing) =>
      `\`SYSTEM 128 // ROLE LOOKUP FAILED\` — unknown role(s): ${(missing || [])
        .map((entry) => `\`${String(entry).slice(0, 40)}\``)
        .join(", ")}.`,
    stickyTooLong: "`SYSTEM 128 // INPUT REJECTED` — sticky text must stay under 1900 characters.",
    panelError: "`SYSTEM 128 // PROTOCOL FAULT` — could not update channel protocol. Check logs and retry.",
  },
};

/**
 * Only top-level text and announcement channels are handled; threads and forums are ignored.
 * @param {import("discord.js").GuildBasedChannel|null|undefined} channel
 */
function isRuleChannel(channel) {
  if (!channel || channel.isThread?.()) return false;
  return RULE_CHANNEL_TYPES.includes(channel.type);
}

/**
 * @param {object} settings
 */
function getRules(settings) {
  return Array.isArray(settings?.channel_rules) ? settings.channel_rules : [];
}

/**
 * @param {object} settings
 * @param {string} channelId
 */
function getRule(settings, channelId) {
  if (!channelId) return null;
  return getRules(settings).find((rule) => rule?.channel_id === channelId) || null;
}

/**
 * Normalize a stored or plain rule into a safe plain object
 * @param {object|null|undefined} rule
 */
function normalizeRule(rule) {
  if (!rule) {
    return {
      channel_id: null,
      media_only: false,
      no_links: false,
      exempt_roles: [],
      sticky: { auto_enabled: true, content: "", message_id: null },
    };
  }
  const plain = typeof rule.toObject === "function" ? rule.toObject() : rule;
  const sticky = plain.sticky || {};
  return {
    channel_id: plain.channel_id || null,
    media_only: Boolean(plain.media_only),
    no_links: Boolean(plain.no_links),
    exempt_roles: Array.isArray(plain.exempt_roles) ? plain.exempt_roles.map((id) => String(id)) : [],
    sticky: {
      auto_enabled: sticky.auto_enabled !== false,
      content: typeof sticky.content === "string" ? sticky.content : "",
      message_id: sticky.message_id ? String(sticky.message_id) : null,
    },
  };
}

/**
 * Get or create a writable rule record on the guild settings document
 * @param {object} settings
 * @param {string} channelId
 */
function ensureRule(settings, channelId) {
  if (!Array.isArray(settings.channel_rules)) settings.channel_rules = [];
  let rule = settings.channel_rules.find((entry) => entry?.channel_id === channelId);
  if (!rule) {
    settings.channel_rules.push({
      channel_id: channelId,
      media_only: false,
      no_links: false,
      exempt_roles: [],
      sticky: { auto_enabled: true, content: "", message_id: null },
    });
    rule = settings.channel_rules[settings.channel_rules.length - 1];
  }
  if (!rule.sticky || typeof rule.sticky !== "object") {
    rule.sticky = { auto_enabled: true, content: "", message_id: null };
  }
  if (rule.sticky.auto_enabled === undefined) rule.sticky.auto_enabled = true;
  if (typeof rule.sticky.content !== "string") rule.sticky.content = "";
  if (!rule.sticky.message_id) rule.sticky.message_id = null;
  if (!Array.isArray(rule.exempt_roles)) rule.exempt_roles = [];
  return rule;
}

/**
 * Remove a channel rule record
 * @param {object} settings
 * @param {string} channelId
 */
function removeRule(settings, channelId) {
  const rules = getRules(settings);
  if (!rules.some((rule) => rule?.channel_id === channelId)) return false;
  settings.channel_rules = rules.filter((rule) => rule?.channel_id !== channelId);
  return true;
}

/**
 * @param {object} rule
 */
function isRuleActive(rule) {
  return Boolean(rule?.media_only || rule?.no_links);
}

/**
 * @param {object} rule
 */
function hasCustomSticky(rule) {
  return Boolean(String(rule?.sticky?.content || "").trim());
}

/**
 * Effective sticky mode: custom overrides auto; auto requires an active rule.
 * @param {object} rule
 * @returns {"auto"|"custom"|"off"}
 */
function getEffectiveStickyMode(rule) {
  const normalized = normalizeRule(rule);
  if (normalized.sticky.content.trim()) return "custom";
  if (normalized.sticky.auto_enabled && isRuleActive(normalized)) return "auto";
  return "off";
}

/**
 * @param {import("discord.js").Guild} guild
 * @param {string[]} roleIds
 */
function getExemptRoleLabels(guild, roleIds) {
  const list = Array.isArray(roleIds) ? roleIds : [];
  if (list.length === 0) return "None";
  return list
    .map((roleId) => {
      const role = guild?.roles?.cache?.get(roleId);
      return role ? `<@&${roleId}>` : `deleted role \`${roleId}\``;
    })
    .join(", ");
}

/**
 * Format role names/mentions safe for panel copy
 * @param {import("discord.js").Guild} guild
 * @param {string[]} roleIds
 */
function formatExemptRoles(guild, roleIds) {
  const labels = getExemptRoleLabels(guild, roleIds);
  return labels.length > 500 ? `${labels.slice(0, 497)}…` : labels;
}

/**
 * @param {object} rule
 */
function summarizeRuleFlags(rule) {
  const parts = [];
  if (rule?.media_only) parts.push("Media-only");
  if (rule?.no_links) parts.push("No-links");
  return parts.length ? parts.join(" + ") : "No filters";
}

/**
 * Missing permissions needed to enforce a rule or manage the sticky in a channel
 * @param {import("discord.js").GuildBasedChannel} channel
 */
function getMissingBotPermissions(channel) {
  const required = ["ViewChannel", "SendMessages", "ManageMessages"];
  const me = channel?.guild?.members?.me;
  const perms = channel?.permissionsFor?.(me);
  if (!perms) return required;
  return required.filter((permission) => !perms.has(permission));
}

/**
 * Staff and configured exception roles bypass the channel rules.
 * @param {import("discord.js").GuildMember} member
 * @param {object} settings
 * @param {object} rule
 * @param {import("discord.js").GuildBasedChannel} channel
 */
function isExempt(member, settings, rule, channel) {
  if (!member) return false;
  if (member.id === member.guild?.ownerId) return true;

  const globalPerms = member.permissions;
  if (globalPerms?.has?.("Administrator")) return true;
  if (globalPerms?.has?.(["KickMembers", "BanMembers", "ManageGuild"])) return true;
  if (hasModRole(member, settings)) return true;

  const channelPerms = channel?.permissionsFor?.(member);
  if (channelPerms?.has?.("ManageMessages") || channelPerms?.has?.("Administrator")) return true;

  const exemptRoles = rule?.exempt_roles || [];
  if (exemptRoles.length > 0 && exemptRoles.some((roleId) => member.roles?.cache?.has(roleId))) return true;
  return false;
}

/**
 * Images, videos and GIF attachments count as allowed media.
 * @param {import("discord.js").Attachment} attachment
 */
function isAllowedMediaAttachment(attachment) {
  if (!attachment) return false;
  const type = String(attachment.contentType || "").toLowerCase();
  if (type) return type.startsWith("image/") || type.startsWith("video/");
  const name = String(attachment.name || attachment.url || "")
    .toLowerCase()
    .split(/[?#]/)[0];
  return MEDIA_EXT.test(name);
}

const SCHEME_LINK = /\bhttps?:\/\/[^\s<>]+/i;
const WWW_LINK = /\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>]*)?/i;
const MARKDOWN_LINK =
  /\[[^\]\n]{1,200}\]\(\s*<?(?:https?:\/\/|www\.|[a-z0-9-]+(?:\.[a-z0-9-]+)+)[^\s)]*/i;
const INVITE_LINK =
  /(?:(?:https?:\/\/)?(?:www\.)?(?:discord\.(?:gg|io|me|li|link|plus)|discord(?:app)?\.com\/invites?|dsc\.gg|invite\.gg)\/[^\s]+|discord(?:app)?\s*(?:\.|dot|\(dot\)|\[dot\])\s*gg\s*\/[^\s]+)/i;

/**
 * Detect URLs, masked links, bare domains and Discord invites in message content.
 * @param {string} content
 */
function containsLink(content) {
  const text = String(content || "");
  if (!text) return false;
  if (SCHEME_LINK.test(text) || WWW_LINK.test(text) || MARKDOWN_LINK.test(text) || INVITE_LINK.test(text)) {
    return true;
  }

  const candidates =
    text.match(
      /(?<![@\w./-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?:\/[^\s<>]*)?/gi
    ) || [];
  for (const candidate of candidates) {
    const token = candidate.replace(/[),.;:!?]+$/g, "");
    if (!token) continue;
    const slashIndex = token.indexOf("/");
    const host = slashIndex === -1 ? token : token.slice(0, slashIndex);
    const tld = host.toLowerCase().split(".").pop() || "";
    if (slashIndex === -1 && FILE_SUFFIXES.has(tld)) continue;
    if (tld.length === 2 || BARE_TLDS.has(tld)) return true;
  }
  return false;
}

/**
 * Evaluate a message against a channel rule record
 * @param {import("discord.js").Message} message
 * @param {object} rule
 * @returns {{violated: boolean, reason: string|null}}
 */
function evaluateMessage(message, rule) {
  const normalized = normalizeRule(rule);
  if (!isRuleActive(normalized)) return { violated: false, reason: null };

  const content = message?.content || "";
  const hasLink = containsLink(content);
  const attachments = [...(message?.attachments?.values?.() || [])];

  if (normalized.media_only) {
    if (hasLink) return { violated: true, reason: "link_in_media" };
    if ((message?.stickers?.size || 0) > 0) {
      return { violated: true, reason: "unsupported_attachment" };
    }
    if (attachments.length === 0) return { violated: true, reason: "media_required" };
    if (!attachments.every(isAllowedMediaAttachment)) {
      return { violated: true, reason: "unsupported_attachment" };
    }
    return { violated: false, reason: null };
  }

  if (normalized.no_links && hasLink) return { violated: true, reason: "links_forbidden" };
  return { violated: false, reason: null };
}

/**
 * Auto-generated sticky body in the bot's System 128 protocol voice
 * @param {object} rule
 * @param {import("discord.js").Guild} guild
 */
function buildAutoStickyBody(rule, guild) {
  const normalized = normalizeRule(rule);
  const blocks = [];
  if (normalized.media_only) {
    blocks.push(
      "**MEDIA GATE // ACTIVE**\nImage, video or GIF attachments only. Captions survive; text-only, stickers, links and other files are purged."
    );
  }
  if (normalized.no_links) {
    blocks.push("**LINK FILTER // ACTIVE**\nLinks are purged on sight. Plain conversation continues.");
  }
  blocks.push(`**EXEMPT ROLES // ${formatExemptRoles(guild, normalized.exempt_roles)}`);
  blocks.push(
    "-# Sticky protocol — relocates below new transmissions. Staff with Manage Messages bypass the gate."
  );
  return blocks.join("\n\n");
}

/**
 * Send an auto-deleting notice using the channel directly so announcement channels are covered too.
 * @param {import("discord.js").GuildBasedChannel} channel
 * @param {string} content
 */
async function sendRuleNotice(channel, content) {
  if (!channel || typeof channel.send !== "function") return;
  const sent = await channel.send({ content, allowedMentions: { parse: [] } }).catch(() => null);
  if (!sent) return;
  const timer = setTimeout(() => {
    sent.delete().catch(() => {});
  }, NOTICE_TTL_SECONDS * 1000);
  timer.unref?.();
}

function shouldSendNotice(guildId, channelId, authorId) {
  const key = `${guildId}:${channelId}:${authorId}`;
  const now = Date.now();
  if (noticeCooldown.size > 5000) {
    for (const [entryKey, timestamp] of noticeCooldown.entries()) {
      if (now - timestamp > NOTICE_COOLDOWN_MS) noticeCooldown.delete(entryKey);
    }
  }
  const last = noticeCooldown.get(key);
  if (last && now - last < NOTICE_COOLDOWN_MS) return false;
  noticeCooldown.set(key, now);
  return true;
}

/**
 * Enforce media-only and no-links rules on a message. Bots, webhooks, staff and exempt roles are skipped.
 * @param {import("discord.js").Message} message
 * @param {object} settings
 * @param {{isEdit?: boolean}} [options]
 */
async function enforceChannelRules(message, settings, { isEdit = false } = {}) {
  const skipped = { violated: false, deleted: false, reason: null };
  if (!message?.guild || !isRuleChannel(message.channel)) return skipped;
  if (message.author?.bot || message.webhookId) return skipped;

  const rawRule = getRule(settings, message.channelId || message.channel.id);
  if (!rawRule) return skipped;
  const rule = normalizeRule(rawRule);
  if (!isRuleActive(rule)) return skipped;

  const member =
    message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (!member) return skipped;
  if (isExempt(member, settings, rule, message.channel)) return skipped;

  const result = evaluateMessage(message, rule);
  if (!result.violated) return skipped;

  const missingPermissions = getMissingBotPermissions(message.channel);
  if (missingPermissions.length > 0 || message.deletable === false) {
    return { violated: true, deleted: false, reason: result.reason, missingPermissions };
  }

  markBotDeleted(message.id);
  let deleted = false;
  try {
    await message.delete();
    deleted = true;
  } catch {
    deleted = false;
  }
  if (!deleted) return { violated: true, deleted: false, reason: result.reason };

  if (shouldSendNotice(message.guild.id, message.channelId, message.author.id)) {
    const notice = COPY.notices[result.reason] || COPY.notices.media_required;
    sendRuleNotice(message.channel, notice).catch(() => {});
  }
  return { violated: true, deleted: true, reason: result.reason, isEdit };
}

/**
 * Remove config for a deleted channel
 * @param {object} settings
 * @param {string} channelId
 */
function cleanupChannelRule(settings, channelId) {
  return removeRule(settings, channelId);
}

module.exports = {
  RULE_CHANNEL_TYPES,
  COPY,
  isRuleChannel,
  getRules,
  getRule,
  normalizeRule,
  ensureRule,
  removeRule,
  cleanupChannelRule,
  isRuleActive,
  hasCustomSticky,
  getEffectiveStickyMode,
  getExemptRoleLabels,
  formatExemptRoles,
  summarizeRuleFlags,
  getMissingBotPermissions,
  isExempt,
  isAllowedMediaAttachment,
  containsLink,
  evaluateMessage,
  buildAutoStickyBody,
  enforceChannelRules,
};
