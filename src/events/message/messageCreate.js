const { commandHandler, automodHandler, statsHandler } = require("@src/handlers");
const { PREFIX_COMMANDS, GUILD_ONLY } = require("@root/config");
const { getSettings } = require("@schemas/Guild");
const { getAfk, clearAfk, afkTimestamp } = require("@helpers/Afk");

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').Message} message
 */
module.exports = async (client, message) => {
  if (!message.guild || message.author.bot) return;
  if (GUILD_ONLY.ENABLED && !GUILD_ONLY.GUILD_IDS.includes(message.guild.id)) return;
  const settings = await getSettings(message.guild);

  // command handler
  let isCommand = false;
  if (PREFIX_COMMANDS.ENABLED) {
    // check for bot mentions
    if (message.content.includes(`${client.user.id}`)) {
      message.channel.safeSend(`> My prefix is \`${settings.prefix}\``);
    }

    if (message.content && message.content.startsWith(settings.prefix)) {
      const invoke = message.content.replace(`${settings.prefix}`, "").split(/\s+/)[0];
      const cmd = client.getCommand(invoke);
      if (cmd) {
        isCommand = true;
        commandHandler.handlePrefixCommand(message, cmd, settings);
      }
    }
  }

  // stats handler
  if (settings.stats.enabled) await statsHandler.trackMessageStats(message, isCommand, settings);

  // afk handler
  if (!isCommand) await handleAfk(message);

  // if not a command
  if (!isCommand) await automodHandler.performAutomod(message, settings);
};

/**
 * Clear the author's AFK status and answer AFK mentions
 * @param {import('discord.js').Message} message
 */
async function handleAfk(message) {
  const authorAfk = await getAfk(message.guild.id, message.author.id);
  if (authorAfk) {
    await clearAfk(message.guild.id, message.author.id);
    await message.channel.safeSend(
      [
        "`SYSTEM 128 // AFK CLEARED`",
        `> OPERATOR: **${message.author.username}**`,
        "> STATUS: **ONLINE**",
        `> AWAY SINCE: ${afkTimestamp(authorAfk.since)}`,
      ].join("\n")
    );
  }

  if (!message.mentions.members) return;

  const notices = [];
  for (const member of message.mentions.members.values()) {
    if (member.id === message.author.id) continue;
    const afk = await getAfk(message.guild.id, member.id);
    if (!afk) continue;
    notices.push(`> **${member.user.username}** // AFK: ${afk.reason} — ${afkTimestamp(afk.since)}`);
  }

  if (notices.length > 0) {
    await message.channel.safeSend(`\`SYSTEM 128 // AFK REGISTRY\`\n${notices.join("\n")}`);
  }
}
