const { ApplicationCommandOptionType } = require("discord.js");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "minage",
  description: "kick accounts younger than a minimum age",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    usage: "<days|off>",
    minArgsCount: 1,
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "days",
        description: "minimum account age in days (0 disables)",
        type: ApplicationCommandOptionType.Integer,
        required: true,
        minValue: 0,
        maxValue: 365,
      },
    ],
  },

  async messageRun(message, args, data) {
    const input = (args[0] || "").toLowerCase();
    const days = ["off", "none", "disable"].includes(input) ? 0 : Number.parseInt(input, 10);
    const response = await setMinAge(data.settings, days);
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const response = await setMinAge(data.settings, interaction.options.getInteger("days"));
    await interaction.followUp(response);
  },
};

async function setMinAge(settings, days) {
  if (!Number.isInteger(days) || days < 0 || days > 365) {
    return "Provide a valid number of days between 0 and 365.";
  }

  settings.automod.min_account_age_days = days;
  await settings.save();

  if (days === 0) return "`SYSTEM 128 // ACCOUNT AGE FILTER` — disabled.";
  return `\`SYSTEM 128 // ACCOUNT AGE FILTER\` — accounts younger than **${days}** day(s) will be kicked.`;
}
