/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "guildrefresh",
  description: "refresh slash commands for this guild",
  category: "ADMIN",
  cooldown: 10,
  validations: [
    {
      callback: (interaction) => {
        const owners = interaction.client?.config?.OWNER_IDS || [];
        return owners.includes(interaction.user.id);
      },
      message: "`SYSTEM 128 // ACCESS DENIED` — only the bot owner can refresh commands.",
    },
  ],
  command: {
    enabled: false,
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [],
  },

  async interactionRun(interaction) {
    const client = interaction.client;
    const guildId = interaction.guildId;
    if (!guildId) {
      return interaction.followUp("`SYSTEM 128 // REFRESH FAILED`\n> This command can only be used in a server.");
    }

    try {
      await client.registerInteractions(guildId);
      return interaction.followUp(
        "`SYSTEM 128 // COMMANDS REFRESHED`\n> Slash commands have been re-registered for this guild."
      );
    } catch (ex) {
      client.logger.error("guildrefresh", ex);
      return interaction.followUp("`SYSTEM 128 // REFRESH FAILED`\n> Check the bot logs for details.");
    }
  },
};
