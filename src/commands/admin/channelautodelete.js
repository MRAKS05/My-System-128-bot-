const { ApplicationCommandOptionType, ChannelType } = require("discord.js");
const {
  MIN_INTERVAL_SECONDS,
  MAX_INTERVAL_SECONDS,
  normalizeTarget: normalizeStoredTarget,
} = require("@helpers/ChannelAutoDelete");

const TARGETS = ["HUMANS", "BOTS", "BOTH"];

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "channelautodelete",
  description: "automatically delete messages in a channel after a delay",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    aliases: ["cautodelete"],
    usage: "<add|remove|list|off>",
    minArgsCount: 1,
    subcommands: [
      {
        trigger: "add <#channel> <interval> [humans|bots|both]",
        description: "auto-delete messages in a channel after <interval> seconds",
      },
      {
        trigger: "remove <#channel>",
        description: "disable auto-delete for a channel",
      },
      {
        trigger: "list",
        description: "list channels with auto-delete enabled",
      },
      {
        trigger: "off",
        description: "disable auto-delete for all channels",
      },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "add",
        description: "auto-delete messages in a channel after a delay",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "interval",
            description: "delay in seconds before a message is deleted (1-86400)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
          },
          {
            name: "target",
            description: "whose messages to delete (default: both)",
            type: ApplicationCommandOptionType.String,
            required: false,
            choices: TARGETS.map((target) => ({
              name: target,
              value: target,
            })),
          },
          {
            name: "channel",
            description: "the target channel (default: current channel)",
            type: ApplicationCommandOptionType.Channel,
            required: false,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
        ],
      },
      {
        name: "remove",
        description: "disable auto-delete for a channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "the target channel",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
        ],
      },
      {
        name: "list",
        description: "list channels with auto-delete enabled",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "off",
        description: "disable auto-delete for all channels",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "").toLowerCase();
    const settings = data.settings;
    let response;

    if (sub === "list") {
      response = listRules(message.guild, settings);
    } else if (sub === "off") {
      response = await clearRules(settings);
    } else if (sub === "remove") {
      let channel;
      if (!args[1]) {
        channel = message.channel;
      } else {
        const match = message.guild.findMatchingChannels(args[1]);
        if (!match.length) return message.safeReply(`No channel found matching \`${args[1]}\``);
        channel = match[0];
      }
      response = await removeRule(channel, settings);
    } else if (sub === "add") {
      let channel;
      let intervalArg;
      let targetArg;

      const query = args[1];
      if (!query) {
        return message.safeReply(
          `Usage: \`${data.prefix}channelautodelete add <#channel> <interval> [humans|bots|both]\``
        );
      }

      if (/^\d+$/.test(query)) {
        channel = message.channel;
        intervalArg = query;
        targetArg = args[2];
      } else {
        const match = message.guild.findMatchingChannels(query);
        if (!match.length) return message.safeReply(`No channel found matching \`${query}\``);
        channel = match[0];
        intervalArg = args[2];
        targetArg = args[3];
      }

      const target = normalizeTarget(targetArg);
      if (!target) return message.safeReply("Invalid target. Use `humans`, `bots` or `both`.");

      response = await upsertRule(message.guild, channel, intervalArg, target, settings);
    } else {
      response = "Invalid command usage. Use `channelautodelete <add|remove|list|off>`";
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;
    let response;

    if (sub === "add") {
      const channel = interaction.options.getChannel("channel") || interaction.channel;
      const interval = interaction.options.getInteger("interval");
      const target = interaction.options.getString("target") || "BOTH";
      response = await upsertRule(interaction.guild, channel, interval, target, settings);
    } else if (sub === "remove") {
      const channel = interaction.options.getChannel("channel");
      response = await removeRule(channel, settings);
    } else if (sub === "list") {
      response = listRules(interaction.guild, settings);
    } else if (sub === "off") {
      response = await clearRules(settings);
    } else {
      response = "Invalid subcommand";
    }

    await interaction.followUp(response);
  },
};

function normalizeTarget(input) {
  if (!input) return "BOTH";
  const value = String(input).toUpperCase();
  return TARGETS.includes(value) ? value : null;
}

function describeTarget(target) {
  const normalized = normalizeStoredTarget(target);
  if (normalized === "HUMANS") return "human";
  if (normalized === "BOTS") return "bot";
  return "all";
}

async function upsertRule(guild, channel, intervalInput, target, settings) {
  if (!channel || !channel.isTextBased()) return "Select a valid text channel";

  const interval = Number(intervalInput);
  if (!Number.isInteger(interval) || interval < MIN_INTERVAL_SECONDS || interval > MAX_INTERVAL_SECONDS) {
    return `Interval must be a whole number of seconds between ${MIN_INTERVAL_SECONDS} and ${MAX_INTERVAL_SECONDS}.`;
  }

  if (!channel.permissionsFor(guild.members.me)?.has("ManageMessages")) {
    return `I need the \`Manage Messages\` permission in ${channel.toString()} to delete messages there.`;
  }

  const rules = Array.isArray(settings.channel_autodelete) ? [...settings.channel_autodelete] : [];
  const index = rules.findIndex((rule) => rule.channel_id === channel.id);
  const rule = { channel_id: channel.id, interval, target };

  if (index >= 0) rules[index] = rule;
  else rules.push(rule);

  settings.channel_autodelete = rules;
  await settings.save();

  return `Auto-delete enabled in ${channel.toString()}: ${describeTarget(target)} messages will be deleted after ${interval}s.`;
}

async function removeRule(channel, settings) {
  if (!channel) return "Select a valid text channel";

  const rules = Array.isArray(settings.channel_autodelete) ? settings.channel_autodelete : [];
  if (!rules.some((rule) => rule.channel_id === channel.id)) {
    return `${channel.toString()} does not have auto-delete configured.`;
  }

  settings.channel_autodelete = rules.filter((rule) => rule.channel_id !== channel.id);
  await settings.save();
  return `Auto-delete disabled for ${channel.toString()}.`;
}

async function clearRules(settings) {
  const rules = Array.isArray(settings.channel_autodelete) ? settings.channel_autodelete : [];
  if (rules.length === 0) return "Channel auto-delete is already disabled.";

  settings.channel_autodelete = [];
  await settings.save();
  return "Channel auto-delete disabled for all channels.";
}

function listRules(guild, settings) {
  const rules = Array.isArray(settings.channel_autodelete) ? settings.channel_autodelete : [];
  if (rules.length === 0) {
    return "Channel auto-delete is disabled. Use `channelautodelete add <#channel> <interval> [humans|bots|both]` to enable it.";
  }

  const lines = rules.map((rule) => {
    const channel = guild.channels.cache.get(rule.channel_id);
    const channelText = channel ? channel.toString() : `\`${rule.channel_id}\` (missing)`;
    return `• ${channelText} — ${describeTarget(rule.target)} messages after ${rule.interval}s`;
  });

  return `**Channel auto-delete:**\n${lines.join("\n")}`;
}
