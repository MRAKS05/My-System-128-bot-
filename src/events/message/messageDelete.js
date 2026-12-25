const { AuditLogEvent, EmbedBuilder } = require("discord.js");
const { getSettings } = require("@schemas/Guild");
const { sendLog } = require("@helpers/LogUtils");
const { logMessageDelete } = require("@helpers/MessageLog");
const { automodHandler } = require("@src/handlers");
const { consumeBotDeleted } = require("@helpers/BotDeleted");
const { handleStickyMessageDelete } = require("@helpers/ChannelSticky");
const { cleanupDeletedMessageRecords } = require("@helpers/EmbedCleanup");

const AUDIT_WAIT_MS = 600;
const AUDIT_WINDOW_MS = 8000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Find the audit-log entry for a deleted message, if the bot can view audit logs
 * @param {import('discord.js').Message} message
 * @returns {Promise<import('discord.js').GuildAuditLogsEntry|null>}
 */
async function findMessageDeleteEntry(message) {
  const me = message.guild.members.me;
  if (!me) return null;
  if (!message.channel.permissionsFor?.(me)?.has("ViewAuditLog")) return null;

  await sleep(AUDIT_WAIT_MS);
  const logs = await message.guild
    .fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit: 10 })
    .catch(() => null);
  if (!logs) return null;

  const cutoff = Date.now() - AUDIT_WINDOW_MS;
  const parentId = message.channel.parentId;
  return (
    logs.entries.find((entry) => {
      if (!entry || entry.createdTimestamp < cutoff) return false;
      if (entry.targetId !== message.author.id) return false;
      const entryChannelId = entry.extra?.channel?.id;
      if (!entryChannelId) return true;
      return entryChannelId === message.channelId || (parentId && entryChannelId === parentId);
    }) || null
  );
}

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').Message|import('discord.js').PartialMessage} message
 */
module.exports = async (client, message) => {
  if (!message.guild) return;

  logMessageDelete(message).catch(() => {});
  await handleStickyMessageDelete(client, message).catch(() => {});
  await cleanupDeletedMessageRecords(message.id).catch(() => {});
  if (message.partial) return;
  if (message.author?.bot) return;

  // ignore messages deleted by automod, purge, channel auto-delete, etc.
  if (automodHandler.consumeAutomodDeleted(message.id)) return;
  if (consumeBotDeleted(message.id)) return;

  const settings = await getSettings(message.guild);
  if (!settings.automod.anti_ghostping) return;
  const { users, roles, everyone } = message.mentions;

  // Check message if it contains mentions
  if (!(users.size > 0 || roles.size > 0 || everyone)) return;

  // Only flag self-deletes; deletions by moderators / others are moderation actions
  const auditEntry = await findMessageDeleteEntry(message);
  if (auditEntry?.executorId && auditEntry.executorId !== message.author.id) return;

  const author = message.author;
  const userMentions = [...users.values()].slice(0, 10).map((user) => `<@${user.id}>`);
  const roleLabels = [...roles.values()].slice(0, 5).map((role) => `@${role.name}`);
  const targets = [...userMentions, ...roleLabels];
  if (everyone) targets.push("@everyone");

  const line = `\`SYSTEM 128 // GHOST PING\` — <@${author.id}> mentioned ${
    targets.join(", ") || "someone"
  } here, then deleted the message.`;

  const channel = message.channel;
  const me = message.guild.members.me;
  if (channel && typeof channel.send === "function" && channel.permissionsFor?.(me)?.has(["ViewChannel", "SendMessages"])) {
    await channel
      .send({
        content: line,
        allowedMentions: { users: [author.id, ...users.keys()].slice(0, 15), parse: [] },
      })
      .catch(() => {});
  }

  if (settings.modlog_channel) {
    const embed = new EmbedBuilder()
      .setAuthor({ name: "Ghost ping detected" })
      .setDescription(
        `**Message:**\n${message.content}\n\n` +
          `**Author:** ${author.tag} \`${author.id}\`\n` +
          `**Channel:** ${channel.toString()}`
      )
      .addFields(
        {
          name: "Members",
          value: users.size.toString(),
          inline: true,
        },
        {
          name: "Roles",
          value: roles.size.toString(),
          inline: true,
        },
        {
          name: "Everyone?",
          value: everyone ? "Yes" : "No",
          inline: true,
        }
      )
      .setFooter({ text: `Sent at: ${message.createdAt}` });

    await sendLog(message.guild, settings.modlog_channel, { embeds: [embed] }).catch(() => {});
  }
};
