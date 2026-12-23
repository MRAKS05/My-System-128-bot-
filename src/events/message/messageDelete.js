const { EmbedBuilder } = require("discord.js");
const { getSettings } = require("@schemas/Guild");
const { sendLog } = require("@helpers/LogUtils");
const { logMessageDelete } = require("@helpers/MessageLog");
const { automodHandler } = require("@src/handlers");
const { consumeBotDeleted } = require("@helpers/BotDeleted");
const { handleStickyMessageDelete } = require("@helpers/ChannelSticky");

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').Message|import('discord.js').PartialMessage} message
 */
module.exports = async (client, message) => {
  if (!message.guild) return;

  logMessageDelete(message).catch(() => {});
  await handleStickyMessageDelete(client, message).catch(() => {});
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
