const { syncNativeAutomod } = require("@helpers/NativeAutomod");

const DEFAULT_ALLOWED_LINKS = [
  "youtube.com",
  "youtu.be",
  "tenor.com",
  "giphy.com",
  "imgur.com",
  "github.com",
  "spotify.com",
  "twitch.tv",
  "soundcloud.com",
  "x.com",
  "twitter.com",
  "tiktok.com",
];

const PRESETS = {
  relaxed: {
    description: "Light moderation: blocks invites, floods, duplicate spam and mass mentions.",
    anti_links: false,
    anti_invites: true,
    anti_spam: true,
    anti_attachments: false,
    anti_massmention: 6,
    max_lines: 20,
    max_mentions: 6,
    max_role_mentions: 4,
    duplicates: true,
    caps: false,
    zalgo: false,
    anti_ghostping: true,
    min_account_age_days: 0,
    raid: { enabled: false, window: 60, joins: 10 },
    native_presets: [],
    link_sensitivity: "low",
    allowDefaultLinks: false,
  },
  recommended: {
    description: "Balanced moderation for a community server.",
    anti_links: true,
    anti_invites: true,
    anti_spam: true,
    anti_attachments: false,
    anti_massmention: 5,
    max_lines: 15,
    max_mentions: 5,
    max_role_mentions: 3,
    duplicates: true,
    caps: true,
    zalgo: true,
    anti_ghostping: true,
    min_account_age_days: 0,
    raid: { enabled: false, window: 60, joins: 10 },
    native_presets: ["SLURS", "SEXUAL_CONTENT"],
    link_sensitivity: "medium",
    allowDefaultLinks: true,
  },
  strict: {
    description: "Aggressive moderation with attachments blocked, new-account gate and anti-raid.",
    anti_links: true,
    anti_invites: true,
    anti_spam: true,
    anti_attachments: true,
    anti_massmention: 3,
    max_lines: 8,
    max_mentions: 3,
    max_role_mentions: 2,
    duplicates: true,
    caps: true,
    zalgo: true,
    anti_ghostping: true,
    min_account_age_days: 3,
    raid: { enabled: true, window: 60, joins: 10 },
    native_presets: ["PROFANITY", "SEXUAL_CONTENT", "SLURS"],
    link_sensitivity: "high",
    allowDefaultLinks: true,
  },
};

/**
 * Apply an automod preset to the guild settings and optionally sync native AutoMod
 * @param {import("discord.js").Guild} guild
 * @param {object} settings
 * @param {string} profile
 * @param {{ sync?: boolean }} [options]
 */
async function applyAutomodPreset(guild, settings, profile, { sync = true } = {}) {
  const key = String(profile || "").toLowerCase();
  const preset = PRESETS[key];
  if (!preset) return { ok: false, error: "Unknown preset. Choose `relaxed`, `recommended` or `strict`." };

  const automod = settings.automod;
  automod.preset = key;
  automod.anti_links = preset.anti_links;
  automod.anti_invites = preset.anti_invites;
  automod.anti_spam = preset.anti_spam;
  automod.anti_attachments = preset.anti_attachments;
  automod.anti_massmention = preset.anti_massmention;
  automod.max_lines = preset.max_lines;
  automod.max_mentions = preset.max_mentions;
  automod.max_role_mentions = preset.max_role_mentions;
  automod.duplicates = preset.duplicates;
  automod.caps = preset.caps;
  automod.zalgo = preset.zalgo;
  automod.anti_ghostping = preset.anti_ghostping;
  automod.min_account_age_days = preset.min_account_age_days;
  automod.link_sensitivity = preset.link_sensitivity;
  if (!automod.raid) automod.raid = {};
  automod.raid.enabled = preset.raid.enabled;
  automod.raid.window = preset.raid.window;
  automod.raid.joins = preset.raid.joins;
  automod.native_presets = [...preset.native_presets];

  if (preset.allowDefaultLinks) {
    const allowed = Array.isArray(automod.allowed_links) ? [...automod.allowed_links] : [];
    for (const domain of DEFAULT_ALLOWED_LINKS) {
      if (!allowed.includes(domain)) allowed.push(domain);
    }
    automod.allowed_links = allowed;
  }

  await settings.save();

  const syncResult = sync ? await syncNativeAutomod(guild, settings).catch(() => null) : null;
  return { ok: true, profile: key, preset, syncResult };
}

module.exports = {
  DEFAULT_ALLOWED_LINKS,
  PRESETS,
  applyAutomodPreset,
};
