const { ApplicationCommandOptionType, ChannelType } = require("discord.js");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");
const { buildStatusPayload } = require("@helpers/AutomodPanel");
const { resolveChannels } = require("@helpers/AutomodParsing");
const WarnSystem = require("@helpers/WarnSystem");

const ACTION_CHOICES = WarnSystem.getActionChoices();

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "automod",
  description: "various automod configuration",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 1,
    subcommands: [
      {
        trigger: "status",
        description: "check automod configuration for this guild",
      },
      {
        trigger: "strikes <number>",
        description: "set the automod ladder strike threshold (final automod rule)",
      },
      {
        trigger: "action <action>",
        description: "set the action for the automod ladder final rule",
      },
      {
        trigger: "debug <on|off>",
        description: "turns on automod for messages sent by admins and moderators",
      },
      {
        trigger: "mentions <members> <roles>",
        description: "set max user mentions and role mentions per message (0 disables)",
      },
      {
        trigger: "whitelist",
        description: "list of channels that are whitelisted",
      },
      {
        trigger: "whitelistadd <channel>, <channel>",
        description: "add one or more channels to the whitelist (comma-separated)",
      },
      {
        trigger: "whitelistremove <channel>, <channel>",
        description: "remove one or more channels from the whitelist (comma-separated)",
      },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "status",
        description: "check automod configuration",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "strikes",
        description: "set the automod ladder strike threshold (final automod rule)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "amount",
            description: "number of strikes (1-1000)",
            required: true,
            type: ApplicationCommandOptionType.Integer,
            minValue: 1,
            maxValue: 1000,
          },
        ],
      },
      {
        name: "action",
        description: "set the action for the automod ladder final rule",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "action",
            description: "action to perform",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: ACTION_CHOICES,
          },
        ],
      },
      {
        name: "debug",
        description: "enable/disable automod for messages sent by admins & moderators",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "status",
            description: "configuration status",
            required: true,
            type: ApplicationCommandOptionType.String,
            choices: [
              {
                name: "ON",
                value: "ON",
              },
              {
                name: "OFF",
                value: "OFF",
              },
            ],
          },
        ],
      },
      {
        name: "mentions",
        description: "set max user and role mentions per message",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "members",
            description: "max user mentions per message (0 disables)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 0,
            maxValue: 50,
          },
          {
            name: "roles",
            description: "max role mentions per message (0 disables)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 0,
            maxValue: 50,
          },
        ],
      },
      {
        name: "whitelist",
        description: "view whitelisted channels",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "whitelistadd",
        description: "add channels to the whitelist",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "channel to add",
            required: false,
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
          {
            name: "channels",
            description: "more channels: mentions, IDs or names separated by commas",
            required: false,
            type: ApplicationCommandOptionType.String,
          },
        ],
      },
      {
        name: "whitelistremove",
        description: "remove channels from the whitelist",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "channel to remove",
            required: false,
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
          {
            name: "channels",
            description: "more channels: mentions, IDs or names separated by commas",
            required: false,
            type: ApplicationCommandOptionType.String,
          },
        ],
      },
    ],
  },

  async messageRun(message, args, data) {
    const input = args[0].toLowerCase();
    const settings = data.settings;

    let response;
    if (input === "status") {
      response = buildStatusPayload(settings, message.guild);
    } else if (input === "strikes") {
      const strikes = Number.parseInt(args[1], 10);
      if (!Number.isInteger(strikes) || strikes < 1) {
        return message.safeReply("Strikes must be a valid number greater than 0");
      }
      response = await setStrikes(message.guild, settings, strikes);
    } else if (input === "action") {
      const action = (args[1] || "").toUpperCase();
      if (!action || !WarnSystem.ACTIONS[action])
        return message.safeReply(`Not a valid action. Action can be ${WarnSystem.ACTION_NAMES.join("/")}`);
      response = await setAction(settings, message.guild, action);
    } else if (input === "debug") {
      const status = (args[1] || "").toLowerCase();
      if (!["on", "off"].includes(status)) return message.safeReply("Invalid status. Value must be `on/off`");
      response = await setDebug(settings, status);
    } else if (input === "mentions") {
      response = await setMentions(
        settings,
        Number.parseInt(args[1], 10),
        Number.parseInt(args[2], 10)
      );
    }

    // whitelist
    else if (input === "whitelist") {
      response = getWhitelist(message.guild, settings);
    }

    // whitelist add
    else if (input === "whitelistadd") {
      const raw = args.slice(1).join(" ").trim();
      if (!raw) return message.safeReply("Provide one or more channels, separated by commas.");
      response = await whiteListAdd(message.guild, settings, raw);
    }

    // whitelist remove
    else if (input === "whitelistremove") {
      const raw = args.slice(1).join(" ").trim();
      if (!raw) return message.safeReply("Provide one or more channels, separated by commas.");
      response = await whiteListRemove(message.guild, settings, raw);
    }

    //
    else response = "Invalid command usage!";
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;

    let response;

    if (sub === "status") response = buildStatusPayload(settings, interaction.guild);
    else if (sub === "strikes")
      response = await setStrikes(interaction.guild, settings, interaction.options.getInteger("amount"));
    else if (sub === "action")
      response = await setAction(settings, interaction.guild, interaction.options.getString("action"));
    else if (sub === "debug") response = await setDebug(settings, interaction.options.getString("status"));
    else if (sub === "mentions") {
      response = await setMentions(
        settings,
        interaction.options.getInteger("members"),
        interaction.options.getInteger("roles")
      );
    } else if (sub === "whitelist") {
      response = getWhitelist(interaction.guild, settings);
    } else if (sub === "whitelistadd") {
      response = await whiteListFromInteraction(interaction, settings, true);
    } else if (sub === "whitelistremove") {
      response = await whiteListFromInteraction(interaction, settings, false);
    }

    await interaction.followUp(response);
  },
};

async function whiteListFromInteraction(interaction, settings, add) {
  const picked = interaction.options.getChannel("channel");
  const raw = interaction.options.getString("channels");
  const channels = [];
  let missing = [];

  if (picked) channels.push(picked);
  if (raw) {
    const resolved = resolveChannels(interaction.guild, raw);
    channels.push(...resolved.found);
    missing = resolved.missing;
  }

  if (!channels.length) {
    return missing.length
      ? `No channels found matching: ${missing.join(", ")}`
      : "Provide a channel, or a comma-separated list of channels in `channels`.";
  }

  const response = add
    ? await applyWhitelistAdd(interaction.guild, settings, channels, missing)
    : await applyWhitelistRemove(interaction.guild, settings, channels, missing);
  return response;
}

async function whiteListAdd(guild, settings, raw) {
  const { found, missing } = resolveChannels(guild, raw);
  if (!found.length) return `No channels found matching: ${missing.join(", ") || raw}`;
  return applyWhitelistAdd(guild, settings, found, missing);
}

async function applyWhitelistAdd(guild, settings, channels, missing = []) {
  const whitelist = settings.automod.wh_channels || (settings.automod.wh_channels = []);
  const added = [];
  const already = [];

  for (const channel of channels) {
    if (whitelist.includes(channel.id)) already.push(channel.toString());
    else {
      whitelist.push(channel.id);
      added.push(channel.toString());
    }
  }

  if (added.length) {
    await settings.save();
    await syncNativeAutomod(guild, settings).catch(() => {});
  }

  const lines = [`Configuration saved! Whitelisted: ${added.join(", ") || "none"}`];
  if (already.length) lines.push(`Already whitelisted: ${already.join(", ")}`);
  if (missing?.length) lines.push(`Not found: ${missing.join(", ")}`);
  return lines.join("\n");
}

async function whiteListRemove(guild, settings, raw) {
  const { found, missing } = resolveChannels(guild, raw);
  if (!found.length) return `No channels found matching: ${missing.join(", ") || raw}`;
  return applyWhitelistRemove(guild, settings, found, missing);
}

async function applyWhitelistRemove(guild, settings, channels, missing = []) {
  const whitelist = settings.automod.wh_channels || [];
  const removed = [];
  const absent = [];

  for (const channel of channels) {
    const index = whitelist.indexOf(channel.id);
    if (index < 0) absent.push(channel.toString());
    else {
      whitelist.splice(index, 1);
      removed.push(channel.toString());
    }
  }

  if (removed.length) {
    await settings.save();
    await syncNativeAutomod(guild, settings).catch(() => {});
  }

  const lines = [`Configuration saved! Removed from whitelist: ${removed.join(", ") || "none"}`];
  if (absent.length) lines.push(`Not whitelisted: ${absent.join(", ")}`);
  if (missing?.length) lines.push(`Not found: ${missing.join(", ")}`);
  return lines.join("\n");
}

async function setStrikes(guild, settings, strikes) {
  const limit = Number.parseInt(strikes, 10);
  if (!Number.isInteger(limit) || limit < 1) return "Warning limit must be a valid number greater than 0.";

  const ladder = WarnSystem.getLadder(settings, "automod");
  const currentLimit = Number(settings.automod?.strikes ?? 0);
  const existing = ladder.find((rule) => rule.limit === currentLimit) || ladder[ladder.length - 1] || null;
  const action = String(existing?.action || settings.automod?.action || "TIMEOUT").toUpperCase();
  const result = WarnSystem.upsertRule(guild, settings, "automod", {
    limit,
    action,
    duration: existing?.action === action ? existing.duration : undefined,
  });
  if (!result.ok) return result.error;

  if (existing && existing.limit !== limit) WarnSystem.removeRule(settings, "automod", existing.limit);
  settings.automod.strikes = limit;
  settings.automod.action = action;
  await settings.save();
  await syncNativeAutomod(guild, settings).catch(() => {});
  return `Configuration saved! Automod ladder: ${limit} strikes → ${WarnSystem.formatRule(result.rule)}`;
}

async function setAction(settings, guild, action) {
  const normalized = String(action || "").toUpperCase();
  if (!WarnSystem.ACTIONS[normalized]) {
    return `Not a valid action. Action can be ${WarnSystem.ACTION_NAMES.join("/")}`;
  }

  const ladder = WarnSystem.getLadder(settings, "automod");
  const currentLimit = Number(settings.automod?.strikes ?? 0);
  const existing = ladder.find((rule) => rule.limit === currentLimit) || ladder[ladder.length - 1] || null;
  const limit = Number(existing?.limit ?? settings.automod?.strikes ?? 10);
  const result = WarnSystem.upsertRule(guild, settings, "automod", {
    limit,
    action: normalized,
    duration: existing?.action === normalized ? existing.duration : undefined,
  });
  if (!result.ok) return result.error;

  settings.automod.strikes = limit;
  settings.automod.action = normalized;
  await settings.save();
  await syncNativeAutomod(guild, settings).catch(() => {});
  return `Configuration saved! Automod ladder action at ${limit} strikes is set to ${normalized}`;
}

async function setDebug(settings, input) {
  const status = input.toLowerCase() === "on";
  settings.automod.debug = status;
  await settings.save();
  return `Configuration saved! Automod debug is now ${status ? "enabled" : "disabled"}`;
}

async function setMentions(settings, members, roles) {
  if (!Number.isInteger(members) || members < 0 || members > 50) {
    return "Max user mentions must be a number between 0 and 50.";
  }
  if (!Number.isInteger(roles) || roles < 0 || roles > 50) {
    return "Max role mentions must be a number between 0 and 50.";
  }
  settings.automod.max_mentions = members;
  settings.automod.max_role_mentions = roles;
  await settings.save();
  return `Configuration saved! Mention limits: ${members || "off"} user(s), ${roles || "off"} role(s).`;
}

function getWhitelist(guild, settings) {
  const whitelist = settings.automod.wh_channels;
  if (!whitelist || !whitelist.length) return "No channels are whitelisted";

  const channels = [];
  for (const channelId of whitelist) {
    const channel = guild.channels.cache.get(channelId);
    if (!channel) continue;
    channels.push(channel.toString());
  }

  return `Whitelisted channels: ${channels.join(", ")}`;
}
