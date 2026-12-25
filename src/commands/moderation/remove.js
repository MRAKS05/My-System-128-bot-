const { ApplicationCommandOptionType } = require("discord.js");
const ResponseUI = require("@helpers/ResponseUI");
const { markBotDeleted } = require("@helpers/BotDeleted");

const MESSAGE_LINK = /^https?:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)\/?$/i;
const SNOWFLAKE = /^\d{17,20}$/;
const REPLY_DELETE_SECONDS = 15;

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "remove",
  description: "removes a message by id or by replying to it",
  category: "MODERATION",
  botPermissions: ["ManageMessages", "ReadMessageHistory"],
  userPermissions: ["ManageMessages"],
  command: {
    enabled: true,
    aliases: ["rm"],
    usage: "[message ID|link]",
    minArgsCount: 0,
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "message",
        description: "message ID or link (omit it to remove the message you replied to)",
        type: ApplicationCommandOptionType.String,
        required: false,
      },
    ],
  },

  async messageRun(message, args) {
    const target = await resolveTarget({
      guild: message.guild,
      channel: message.channel,
      referenceId: message.reference?.messageId,
      input: args[0],
    });
    const response = await removeMessage(target, message.author.tag);
    await message.safeReply(response, REPLY_DELETE_SECONDS);
  },

  async interactionRun(interaction) {
    const target = await resolveTarget({
      guild: interaction.guild,
      channel: interaction.channel,
      referenceId: null,
      input: interaction.options.getString("message"),
    });
    const response = await removeMessage(target, interaction.user.tag);
    const reply = await interaction.followUp(response);
    scheduleDelete(reply);
  },
};

function scheduleDelete(reply) {
  if (!reply) return;
  setTimeout(() => {
    if (reply.deletable) reply.delete().catch(() => {});
  }, REPLY_DELETE_SECONDS * 1000);
}

/**
 * Work out which channel and message the command should target
 * @param {{ guild: import('discord.js').Guild, channel: import('discord.js').GuildBasedChannel, referenceId?: string, input?: string }} context
 */
async function resolveTarget({ guild, channel, referenceId, input }) {
  let raw = String(input || "").trim();
  if (!raw && referenceId) raw = referenceId;
  raw = raw.replace(/^<|>$/g, "");

  if (!raw) {
    return {
      error: ResponseUI.box(
        "MESSAGE REMOVE",
        [["status", "no target"]],
        "Provide a message ID, a message link, or reply to the message with `rm`."
      ),
    };
  }

  const link = raw.match(MESSAGE_LINK);
  if (link) {
    const [, guildId, channelId, messageId] = link;
    if (guildId !== guild.id) {
      return {
        error: ResponseUI.box(
          "MESSAGE REMOVE",
          [["status", "wrong server"]],
          "That message belongs to another server."
        ),
      };
    }

    channel =
      guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel) {
      return {
        error: ResponseUI.box(
          "MESSAGE REMOVE",
          [["status", "channel not found"]],
          "I cannot access the channel from that link."
        ),
      };
    }
    raw = messageId;
  }

  if (!SNOWFLAKE.test(raw)) {
    return {
      error: ResponseUI.box(
        "MESSAGE REMOVE",
        [
          ["status", "invalid id"],
          ["input", raw.slice(0, 60)],
        ],
        "Provide a valid message ID or link."
      ),
    };
  }

  return { channel, messageId: raw };
}

/**
 * @param {{ channel?: import('discord.js').GuildBasedChannel, messageId?: string, error?: string }} target
 * @param {string} by
 */
async function removeMessage(target, by) {
  if (target.error) return target.error;

  const { channel, messageId } = target;
  const channelName = channel.name ? `#${channel.name}` : channel.id;

  const message = await channel.messages.fetch(messageId).catch(() => null);
  if (!message) {
    return ResponseUI.box(
      "MESSAGE REMOVE",
      [
        ["status", "not found"],
        ["message", messageId],
        ["channel", channelName],
      ],
      "That message does not exist in this channel."
    );
  }

  if (!message.deletable) {
    return ResponseUI.box(
      "MESSAGE REMOVE",
      [
        ["status", "blocked"],
        ["message", messageId],
      ],
      "I do not have permission to delete that message."
    );
  }

  try {
    markBotDeleted(message.id);
    await message.delete(`Removed by ${by}`);
    return ResponseUI.box(
      "MESSAGE REMOVED",
      [
        ["message", messageId],
        ["channel", channelName],
        ["moderator", by],
      ],
      "Message deleted."
    );
  } catch {
    return ResponseUI.box(
      "MESSAGE REMOVE",
      [
        ["status", "failed"],
        ["message", messageId],
      ],
      "Discord rejected the delete request."
    );
  }
}
