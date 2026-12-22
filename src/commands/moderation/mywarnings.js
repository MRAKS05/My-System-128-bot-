const { getSettings } = require("@schemas/Guild");
const { getMember } = require("@schemas/Member");
const { buildWarningViewPayload, startWarningViewCollector } = require("@helpers/WarnNotice");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "mywarnings",
  description: "view your own warnings and automod strikes",
  category: "MODERATION",
  command: {
    enabled: true,
    aliases: ["mywarns"],
    minArgsCount: 0,
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [],
  },

  async messageRun(message, args, data) {
    const settings = data?.settings || (await getSettings(message.guild));
    const memberDb = await getMember(message.guild.id, message.author.id);
    const payload = await buildWarningViewPayload({
      guild: message.guild,
      target: message.member,
      settings,
      memberDb,
    });
    const sent = await message.safeReply(payload);
    if (sent) {
      startWarningViewCollector({
        message: sent,
        userId: message.author.id,
        guild: message.guild,
        target: message.member,
        settings,
        memberDb,
      });
    }
  },

  async interactionRun(interaction, data) {
    const settings = data?.settings || (await getSettings(interaction.guild));
    const memberDb = await getMember(interaction.guild.id, interaction.user.id);
    const payload = await buildWarningViewPayload({
      guild: interaction.guild,
      target: interaction.member,
      settings,
      memberDb,
    });
    const sent = await interaction.followUp(payload);
    if (sent) {
      startWarningViewCollector({
        message: sent,
        userId: interaction.user.id,
        guild: interaction.guild,
        target: interaction.member,
        settings,
        memberDb,
      });
    }
  },
};
