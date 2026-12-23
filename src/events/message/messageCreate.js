const { commandHandler, automodHandler, statsHandler } = require("@src/handlers");
const { PREFIX_COMMANDS, GUILD_ONLY } = require("@root/config");
const { getSettings } = require("@schemas/Guild");
const { getAfk, clearAfk, afkTimestamp, relativeTimestamp, addPing, drainPings } = require("@helpers/Afk");
const { parseCommand, isEmptyInvocation } = require("@helpers/Utils");
const ResponseUI = require("@helpers/ResponseUI");
const { scheduleChannelAutoDelete } = require("@helpers/ChannelAutoDelete");
const { enforceChannelRules } = require("@helpers/ChannelRules");
const { scheduleStickyBump } = require("@helpers/ChannelSticky");
const { getForumConfig, isForumStarter } = require("@helpers/ForumPosts");

const afkNoticeCooldown = new Map();
const AFK_NOTICE_MS = 60 * 1000;
const AFK_MESSAGE_TTL_SECONDS = 15;

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').Message} message
 */
module.exports = async (client, message) => {
  if (!message.guild) return;
  if (GUILD_ONLY.ENABLED && !GUILD_ONLY.GUILD_IDS.includes(message.guild.id)) return;
  const settings = await getSettings(message.guild);

  scheduleChannelAutoDelete(message, settings);
  if (message.author.bot || message.webhookId) return;

  const ruleResult = await enforceChannelRules(message, settings);
  if (ruleResult.deleted) return;
  scheduleStickyBump(client, message.channel, settings);

  // command handler
  let isCommand = false;
  if (PREFIX_COMMANDS.ENABLED) {
    const invocation = parseCommand(message.content, settings.prefix, client.user.id);
    if (invocation) {
      const cmd = client.getCommand(invocation.invoke);
      if (cmd) {
        isCommand = true;
        await commandHandler.handlePrefixCommand(message, cmd, settings, invocation.invoke, invocation.args);
      } else {
        isCommand = true;
        await message.safeReply(ResponseUI.commandNotFound(invocation.invoke, settings.prefix));
      }
    } else if (isEmptyInvocation(message.content, settings.prefix, client.user.id)) {
      await message.channel.safeSend(ResponseUI.emptyMention(settings.prefix));
    }
  }

  // stats handler
  if (settings.stats.enabled) await statsHandler.trackMessageStats(message, isCommand, settings);

  // afk handler
  if (!isCommand) await handleAfk(message);

  // if not a command
  if (!isCommand) {
    // managed forum starters are handled by the threadCreate listener
    const managedForumStarter =
      isForumStarter(message) && Boolean(getForumConfig(settings, message.channel.parentId));
    if (!managedForumStarter) await automodHandler.performAutomod(message, settings);
  }
};

/**
 * Clear the author's AFK status and answer AFK mentions
 * @param {import('discord.js').Message} message
 */
async function handleAfk(message) {
  const authorAfk = await getAfk(message.guild.id, message.author.id);
  if (authorAfk) {
    const awaySince = authorAfk.since;
    await clearAfk(message.guild.id, message.author.id, message.member);
    const pings = await drainPings(message.guild.id, message.author.id);

    const lines = [
      "`SYSTEM 128 // AFK CLEARED`",
      `> OPERATOR: **${message.author.username}**`,
      "> STATUS: **ONLINE**",
      `> AWAY SINCE: ${afkTimestamp(awaySince)}`,
    ];

    if (pings.length) {
      lines.push(`> PINGS WHILE AWAY: **${pings.length}**`);
      for (const ping of pings.slice(-10)) {
        const url = `https://discord.com/channels/${message.guild.id}/${ping.channel_id}/${ping.message_id}`;
        lines.push(`> • ${relativeTimestamp(ping.created_at)} — [jump](${url})`);
      }
    } else {
      lines.push("> PINGS WHILE AWAY: **0**");
    }

    await message.channel.safeSend(lines.join("\n"), AFK_MESSAGE_TTL_SECONDS);
  }

  if (!message.mentions.members) return;

  const notices = [];
  for (const member of message.mentions.members.values()) {
    if (member.id === message.author.id) continue;
    const afk = await getAfk(message.guild.id, member.id);
    if (!afk) continue;

    await addPing(message.guild.id, member.id, {
      author_id: message.author.id,
      channel_id: message.channelId,
      message_id: message.id,
    });

    const key = `${message.guild.id}|${member.id}|${message.channelId}`;
    if (Date.now() - (afkNoticeCooldown.get(key) || 0) < AFK_NOTICE_MS) continue;
    afkNoticeCooldown.set(key, Date.now());

    notices.push(`> **${member.user.username}** // AFK: ${afk.reason} — ${afkTimestamp(afk.since)}`);
  }

  if (notices.length > 0) {
    await message.channel.safeSend(`\`SYSTEM 128 // AFK REGISTRY\`\n${notices.join("\n")}`, AFK_MESSAGE_TTL_SECONDS);
  }
}
