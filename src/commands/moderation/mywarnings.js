const { getSettings } = require("@schemas/Guild");
const { getMember } = require("@schemas/Member");
const { buildMemberOverviewEmbed } = require("@helpers/WarnNotice");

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
    const embed = await buildMemberOverviewEmbed(message.guild, message.member, settings, memberDb);
    await message.safeReply({ embeds: [embed] });
  },

  async interactionRun(interaction, data) {
    const settings = data?.settings || (await getSettings(interaction.guild));
    const memberDb = await getMember(interaction.guild.id, interaction.user.id);
    const embed = await buildMemberOverviewEmbed(interaction.guild, interaction.member, settings, memberDb);
    await interaction.followUp({ embeds: [embed] });
  },
};
