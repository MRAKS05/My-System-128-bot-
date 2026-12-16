const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { syncNativeAutomod, formatSyncResult } = require("@helpers/NativeAutomod");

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
    allowDefaultLinks: true,
  },
};

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "preset",
  description: "apply an automod preset configuration",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 0,
    usage: "[relaxed|recommended|strict]",
    subcommands: [
      { trigger: "relaxed", description: "light moderation preset" },
      { trigger: "recommended", description: "balanced moderation preset" },
      { trigger: "strict", description: "aggressive moderation preset" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "profile",
        description: "preset profile to apply (default: recommended)",
        type: ApplicationCommandOptionType.String,
        required: false,
        choices: [
          { name: "Relaxed", value: "relaxed" },
          { name: "Recommended", value: "recommended" },
          { name: "Strict", value: "strict" },
        ],
      },
    ],
  },

  async messageRun(message, args, data) {
    const profile = (args[0] || "recommended").toLowerCase();
    const response = await applyPreset(message.guild, data.settings, profile);
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const profile = (interaction.options.getString("profile") || "recommended").toLowerCase();
    const response = await applyPreset(interaction.guild, data.settings, profile);
    await interaction.followUp(response);
  },
};

async function applyPreset(guild, settings, profile) {
  const preset = PRESETS[profile];
  if (!preset) return "Unknown preset. Choose `relaxed`, `recommended` or `strict`.";

  const automod = settings.automod;
  automod.preset = profile;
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

  const sync = await syncNativeAutomod(guild, settings);
  const syncText = formatSyncResult(sync);

  const lines = [
    `Preset **${profile}** applied — ${preset.description}`,
    "",
    `• Links: ${preset.anti_links ? "blocked (safe domains allowed)" : "allowed"}`,
    `• Invites: ${preset.anti_invites ? "blocked" : "allowed"}`,
    `• Anti-spam: ${preset.anti_spam ? "on" : "off"}`,
    `• Attachments: ${preset.anti_attachments ? "blocked" : "allowed"}`,
    `• Mass mentions: ${preset.anti_massmention}+`,
    `• Max lines: ${preset.max_lines}`,
    `• Mentions: ${preset.max_mentions} users / ${preset.max_role_mentions} roles`,
    `• Duplicates: ${preset.duplicates ? "on" : "off"} · Caps: ${preset.caps ? "on" : "off"} · Zalgo: ${preset.zalgo ? "on" : "off"}`,
    `• Anti-ghostping: ${preset.anti_ghostping ? "on" : "off"} · Min account age: ${preset.min_account_age_days}d`,
    `• Anti-raid: ${preset.raid.enabled ? `on (${preset.raid.joins} joins / ${preset.raid.window}s)` : "off"}`,
    `• Native presets: ${preset.native_presets.length ? preset.native_presets.join(", ") : "none"}`,
    "",
    `Warning limit/action unchanged: **${settings.max_warn?.limit ?? 10} warnings → ${settings.max_warn?.action ?? "TIMEOUT"}**`,
  ];
  if (syncText) lines.push(syncText);

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.SUCCESS)
    .setAuthor({ name: "Automod · Preset Applied", iconURL: guild.iconURL() })
    .setDescription(lines.join("\n").slice(0, 4000));

  return { embeds: [embed] };
}
