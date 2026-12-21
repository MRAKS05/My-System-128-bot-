const { inviteHandler, autoroleHandler, welcomeHandler } = require("@src/handlers");
const { getSettings } = require("@schemas/Guild");
const { lockdownGuild } = require("@helpers/Lockdown");
const { sendLog } = require("@helpers/LogUtils");
const { EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");

const joinTracker = new Map();
const lastRaidAlert = new Map();
const RAID_COOLDOWN = 5 * 60 * 1000;

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').GuildMember} member
 */
module.exports = async (client, member) => {
  if (!member || !member.guild) return;

  const { guild } = member;
  const settings = await getSettings(guild);
  const automod = settings.automod;

  // Minimum account age
  if (!member.user.bot && automod.min_account_age_days > 0) {
    const ageDays = (Date.now() - member.user.createdTimestamp) / (24 * 60 * 60 * 1000);
    if (ageDays < automod.min_account_age_days) {
      await member
        .send(
          `Your account is too new to join **${guild.name}** (minimum ${automod.min_account_age_days} days).`
        )
        .catch(() => {});
      await member.kick(`[AutoMod] Account younger than ${automod.min_account_age_days} days`).catch(() => {});
      return;
    }
  }

  // Autorole (supports conditions: ALL, HUMAN, BOT, BOOSTER)
  await autoroleHandler.applyAutoroles(member, settings, "JOIN").catch((ex) => client.logger.error("autorole", ex));

  // Check for counter channel
  if (settings.counters.find((doc) => ["MEMBERS", "BOTS", "USERS"].includes(doc.counter_type.toUpperCase()))) {
    if (member.user.bot) {
      settings.data.bots += 1;
      await settings.save();
    }
    if (!client.counterUpdateQueue.includes(guild.id)) client.counterUpdateQueue.push(guild.id);
  }

  // Check if invite tracking is enabled
  if (settings.invite.tracking) await inviteHandler.trackJoinedMember(member);

  // Custom join message (disabled by default)
  await welcomeHandler.handleMemberJoin(member, settings).catch((ex) => client.logger.error("welcome", ex));

  // Anti-raid join detection
  const raid = automod.raid;
  if (!member.user.bot && raid?.enabled) {
    const now = Date.now();
    const windowMs = (raid.window || 60) * 1000;
    const threshold = raid.joins || 10;

    const joins = (joinTracker.get(guild.id) || []).filter((timestamp) => now - timestamp <= windowMs);
    joins.push(now);
    joinTracker.set(guild.id, joins);

    const lastAlert = lastRaidAlert.get(guild.id) || 0;
    if (joins.length >= threshold && now - lastAlert > RAID_COOLDOWN) {
      lastRaidAlert.set(guild.id, now);
      joinTracker.set(guild.id, []);

      const changed = await lockdownGuild(guild, { by: "AutoMod anti-raid", settings });

      if (settings.modlog_channel) {
        const embed = new EmbedBuilder()
          .setColor(EMBED_COLORS.ERROR)
          .setAuthor({ name: "AutoMod · Anti-Raid" })
          .setDescription(
            `**${joins.length}** joins in **${Math.round(windowMs / 1000)}s**.\nLocked **${changed}** channel(s).\n` +
              "Run `lockdown off` when it is safe to reopen."
          )
          .setTimestamp();
        await sendLog(guild, settings.modlog_channel, { embeds: [embed] });
      }
    }
  }
};
