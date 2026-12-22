const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { formatSyncResult } = require("@helpers/NativeAutomod");
const { applyAutomodPreset } = require("@helpers/AutomodPreset");
const WarnSystem = require("@helpers/WarnSystem");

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
    const response = await buildPresetResponse(message.guild, data.settings, profile);
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const profile = (interaction.options.getString("profile") || "recommended").toLowerCase();
    const response = await buildPresetResponse(interaction.guild, data.settings, profile);
    await interaction.followUp(response);
  },
};

async function buildPresetResponse(guild, settings, profile) {
  const result = await applyAutomodPreset(guild, settings, profile);
  if (!result.ok) return result.error;

  const { preset } = result;
  const syncText = formatSyncResult(result.syncResult);
  const lines = [
    `Preset **${result.profile}** applied — ${preset.description}`,
    "",
    `• Links: ${
      preset.anti_links
        ? `malicious links blocked via threat lists (${preset.link_sensitivity} sensitivity)`
        : "allowed"
    }`,
    `• Invites: ${preset.anti_invites ? "blocked" : "allowed"}`,
    `• Anti-spam: ${preset.anti_spam ? "on" : "off"}`,
    `• Attachments: ${preset.anti_attachments ? "blocked" : "allowed"}`,
    `• Mass mentions: ${preset.anti_massmention}+`,
    `• Max lines: ${preset.max_lines}`,
    `• Mentions: ${preset.max_mentions} users / ${preset.max_role_mentions} roles`,
    `• Duplicates: ${preset.duplicates ? "on" : "off"} · Caps: ${preset.caps ? "on" : "off"} · Zalgo: ${
      preset.zalgo ? "on" : "off"
    }`,
    `• Anti-ghostping: ${preset.anti_ghostping ? "on" : "off"} · Min account age: ${preset.min_account_age_days}d`,
    `• Anti-raid: ${preset.raid.enabled ? `on (${preset.raid.joins} joins / ${preset.raid.window}s)` : "off"}`,
    `• Native presets: ${preset.native_presets.length ? preset.native_presets.join(", ") : "none"}`,
    "",
    `Automod ladder unchanged:\n${WarnSystem.formatLadder(WarnSystem.getLadder(settings, "automod"))}`,
  ];
  if (syncText) lines.push(syncText);

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.SUCCESS)
    .setAuthor({ name: "Automod · Preset Applied", iconURL: guild.iconURL() })
    .setDescription(lines.join("\n").slice(0, 4000));

  return { embeds: [embed] };
}
