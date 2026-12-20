const { ApplicationCommandOptionType, ChannelType } = require("discord.js");
const { ensureMessageLog, migrateMessageLogSettings } = require("@helpers/MessageLog");

const MODES = [
  { name: "Text only", value: "TEXT" },
  { name: "Attachments only", value: "ATTACHMENTS" },
  { name: "Both text and attachments", value: "BOTH" },
];

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "msglog",
  description: "configure the message log channel and content mode",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    usage: "<channel #channel|mode <text|attachments|both>|status|off>",
    minArgsCount: 1,
    subcommands: [
      { trigger: "channel <#channel>", description: "set the dedicated message-log channel" },
      { trigger: "mode <text|attachments|both>", description: "choose what message logs include" },
      { trigger: "status", description: "show the current message-log configuration" },
      { trigger: "off", description: "disable message logging" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "channel",
        description: "set the dedicated message-log channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "the message log channel",
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
            required: true,
          },
        ],
      },
      {
        name: "mode",
        description: "choose what message logs include",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "mode",
            description: "what to log on delete/edit/bulk delete",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: MODES,
          },
        ],
      },
      {
        name: "status",
        description: "show the current message-log configuration",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "off",
        description: "disable message logging",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    let sub = (args[0] || "status").toLowerCase();
    let channel;
    let mode;

    if (sub === "add") sub = "channel";
    if (sub === "list") sub = "status";

    if (sub === "channel") {
      channel = message.mentions.channels.first() || message.guild.findMatchingChannels(args[1] || "")[0];
      if (!channel) return message.safeReply("Mention the log channel, for example: `msglog channel #logs`");
    } else if (sub === "mode") {
      mode = (args[1] || "").toUpperCase();
    }

    const response = await updateConfig(message.guild, data.settings, sub, channel, mode);
    return message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const channel = sub === "channel" ? interaction.options.getChannel("channel") : null;
    const mode = sub === "mode" ? interaction.options.getString("mode") : null;
    const response = await updateConfig(interaction.guild, data.settings, sub, channel, mode);
    return interaction.followUp(response);
  },
};

/**
 * @param {import("discord.js").Guild} guild
 * @param {object} settings
 * @param {string} sub
 * @param {import("discord.js").GuildBasedChannel} [channel]
 * @param {string} [modeInput]
 */
async function updateConfig(guild, settings, sub, channel, modeInput) {
  const ml = ensureMessageLog(settings);
  let migrationNote = "";
  if (["status", "mode"].includes(sub)) {
    const migrated = await migrateMessageLogSettings(guild, settings);
    if (migrated.migrated) {
      migrationNote = `\n> Adopted legacy message log channel <#${migrated.channelId}>. Review it with \`/msglog status\`.`;
    }
  }

  switch (sub) {
    case "channel": {
      if (!channel || !channel.isTextBased()) return "Select a valid text channel.";
      if (settings.modlog_channel && channel.id === settings.modlog_channel) {
        return "The message-log channel must be different from the mod-log channel.";
      }
      const me = guild.members.me;
      const perms = me ? channel.permissionsFor(me) : null;
      if (!perms || !perms.has(["ViewChannel", "ReadMessageHistory", "SendMessages"])) {
        return "I need `View Channel`, `Read Message History` and `Send Messages` in that channel.";
      }
      ml.channel_id = channel.id;
      if (!ml.mode) ml.mode = "BOTH";
      settings.msglog_channels = [];
      await settings.save();
      return `\`SYSTEM 128 // MESSAGE LOG\` — logging to ${channel.toString()} (mode: **${ml.mode}**)\n> Delete, edit and bulk-delete events are logged in Components V2 cards.`;
    }

    case "mode": {
      const nextMode = String(modeInput || "").toUpperCase();
      if (!["TEXT", "ATTACHMENTS", "BOTH"].includes(nextMode)) {
        return "Mode must be `text`, `attachments` or `both`.";
      }
      ml.mode = nextMode;
      await settings.save();
      const channelNote = ml.channel_id
        ? `for ${settings.message_log.channel_id === settings.modlog_channel ? "invalid channel (same as mod-log!)" : `<#${ml.channel_id}>`}`
        : "— no message-log channel configured yet";
      return `Message log mode set to **${nextMode}** ${channelNote}.${migrationNote}`;
    }

    case "status": {
      const channelId = ml.channel_id;
      const sameAsModlog = Boolean(channelId && settings.modlog_channel && channelId === settings.modlog_channel);
      const lines = [
        "`SYSTEM 128 // MESSAGE LOG STATUS`",
        `> Channel: ${channelId ? `<#${channelId}>` : "Not configured"}`,
        `> Mode: **${ml.mode || "BOTH"}**`,
        `> Mod-log channel: ${settings.modlog_channel ? `<#${settings.modlog_channel}>` : "Not configured"}`,
        `> Same as mod-log: ${sameAsModlog ? "**YES — message logging will be ignored**" : "No"}`,
      ];
      return `${lines.join("\n")}${migrationNote}`;
    }

    case "off": {
      const hasOld = Array.isArray(settings.msglog_channels) && settings.msglog_channels.length > 0;
      if (!ml.channel_id && !hasOld) return "Message logging is already disabled.";
      ml.channel_id = null;
      if (!ml.mode) ml.mode = "BOTH";
      settings.msglog_channels = [];
      await settings.save();
      return "Message logging disabled.";
    }

    default:
      return "Incorrect usage. Use `msglog <channel #channel|mode <text|attachments|both>|status|off>`";
  }
}
