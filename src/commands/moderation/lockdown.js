const { ApplicationCommandOptionType } = require("discord.js");
const { lockdownGuild, liftLockdown } = require("@helpers/Lockdown");
const { getModResponseEmbed } = require("@helpers/ModResponses");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "lockdown",
  description: "locks or unlocks the server channels",
  category: "MODERATION",
  botPermissions: ["ManageChannels"],
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    usage: "[off]",
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "on",
        description: "lock the server channels",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "off",
        description: "lift the lockdown",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const enable = (args[0] || "on").toLowerCase() !== "off";
    const response = await applyLockdown(message.guild, message.author.tag, enable, data.settings);
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const enable = interaction.options.getSubcommand() !== "off";
    const response = await applyLockdown(interaction.guild, interaction.user.tag, enable, data.settings);
    await interaction.followUp(response);
  },
};

/**
 * @param {import('discord.js').Guild} guild
 * @param {string} by
 * @param {boolean} enable
 * @param {object} settings
 */
async function applyLockdown(guild, by, enable, settings) {
  if (enable) {
    const changed = await lockdownGuild(guild, { channelIds: settings.lockdown_channels, by, settings });
    if (!changed) return "`SYSTEM 128 // LOCKDOWN` — no channels required locking.";
    return getModResponseEmbed("lockdown", {
      target: String(changed),
      moderator: by,
      reason: "Manual lockdown",
      extras: [{ name: "CHANNELS LOCKED", value: String(changed) }],
    });
  }

  const changed = await liftLockdown(guild, settings.lockdown_channels, by, settings);
  if (!changed) return "`SYSTEM 128 // LOCKDOWN LIFTED` — no locked channels found.";
  return getModResponseEmbed("unlock", {
    target: String(changed),
    moderator: by,
    reason: "Manual unlock",
    extras: [{ name: "CHANNELS REOPENED", value: String(changed) }],
  });
}
