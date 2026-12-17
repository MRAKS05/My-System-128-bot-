const { autoroleHandler } = require("@src/handlers");
const { getSettings } = require("@schemas/Guild");

/**
 * Apply/remove BOOSTER autoroles when a member starts or stops boosting
 * @param {import("@src/structures").BotClient} client
 * @param {import("discord.js").GuildMember} oldMember
 * @param {import("discord.js").GuildMember} newMember
 */
module.exports = async (client, oldMember, newMember) => {
  if (!newMember?.guild || newMember.user?.bot) return;
  if (Boolean(oldMember.boosted) === Boolean(newMember.boosted)) return;

  try {
    const settings = await getSettings(newMember.guild);
    const rules = autoroleHandler
      .getAutoroleRules(settings)
      .filter((rule) => rule.enabled !== false && String(rule.condition).toUpperCase() === "BOOSTER");
    if (rules.length === 0) return;

    await autoroleHandler.applyAutoroles(newMember, settings, newMember.boosted ? "BOOST" : "UNBOOST");
  } catch (ex) {
    client.logger.error("guildMemberUpdate.autorole", ex);
  }
};
