const { EmbedBuilder, ApplicationCommandOptionType, ChannelType } = require("discord.js");
const { EMBED_COLORS } = require("@root/config.js");
const { stripIndent } = require("common-tags");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");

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
        description: "maximum number of strikes a member can receive before taking an action",
      },
      {
        trigger: "action <TIMEOUT|KICK|BAN>",
        description: "set action to be performed after receiving maximum strikes",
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
        trigger: "whitelistadd <channel>",
        description: "add a channel to the whitelist",
      },
      {
        trigger: "whitelistremove <channel>",
        description: "remove a channel from the whitelist",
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
        description: "set maximum number of strikes before taking an action",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "amount",
            description: "number of strikes (default 5)",
            required: true,
            type: ApplicationCommandOptionType.Integer,
          },
        ],
      },
      {
        name: "action",
        description: "set action to be performed after receiving maximum strikes",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "action",
            description: "action to perform",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: [
              {
                name: "TIMEOUT",
                value: "TIMEOUT",
              },
              {
                name: "KICK",
                value: "KICK",
              },
              {
                name: "BAN",
                value: "BAN",
              },
            ],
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
        description: "add a channel to the whitelist",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "channel to add",
            required: true,
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText],
          },
        ],
      },
      {
        name: "whitelistremove",
        description: "remove a channel from the whitelist",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "channel to remove",
            required: true,
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText],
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
      response = await getStatus(settings, message.guild);
    } else if (input === "strikes") {
      const strikes = args[1];
      if (isNaN(strikes) || Number.parseInt(strikes) < 1) {
        return message.safeReply("Strikes must be a valid number greater than 0");
      }
      response = await setStrikes(settings, strikes);
    } else if (input === "action") {
      const action = (args[1] || "").toUpperCase();
      if (!action || !["TIMEOUT", "KICK", "BAN"].includes(action))
        return message.safeReply("Not a valid action. Action can be `Timeout`/`Kick`/`Ban`");
      response = await setAction(settings, message.guild, action);
    } else if (input === "debug") {
      const status = (args[1] || "").toLowerCase();
      if (!["on", "off"].includes(status)) return message.safeReply("Invalid status. Value must be `on/off`");
      response = await setDebug(settings, status);
    } else if (input === "mentions") {
      response = await setMentions(settings, Number.parseInt(args[1], 10), Number.parseInt(args[2], 10));
    }

    // whitelist
    else if (input === "whitelist") {
      response = getWhitelist(message.guild, settings);
    }

    // whitelist add
    else if (input === "whitelistadd") {
      const match = message.guild.findMatchingChannels(args[1]);
      if (!match.length) return message.safeReply(`No channel found matching ${args[1]}`);
      response = await whiteListAdd(message.guild, settings, match[0].id);
    }

    // whitelist remove
    else if (input === "whitelistremove") {
      const match = message.guild.findMatchingChannels(args[1]);
      if (!match.length) return message.safeReply(`No channel found matching ${args[1]}`);
      response = await whiteListRemove(message.guild, settings, match[0].id);
    }

    //
    else response = "Invalid command usage!";
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;

    let response;

    if (sub === "status") response = await getStatus(settings, interaction.guild);
    else if (sub === "strikes") response = await setStrikes(settings, interaction.options.getInteger("amount"));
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
      const channelId = interaction.options.getChannel("channel").id;
      response = await whiteListAdd(interaction.guild, settings, channelId);
    } else if (sub === "whitelistremove") {
      const channelId = interaction.options.getChannel("channel").id;
      response = await whiteListRemove(interaction.guild, settings, channelId);
    }

    await interaction.followUp(response);
  },
};

async function getStatus(settings, guild) {
  const { automod } = settings;
  const logChannel = settings.modlog_channel
    ? guild.channels.cache.get(settings.modlog_channel)?.toString() || `<#${settings.modlog_channel}> (missing)`
    : "Not Configured";
  const warnLimit = settings.max_warn?.limit ?? automod.strikes ?? 10;
  const warnAction = settings.max_warn?.action || automod.action || "TIMEOUT";
  const allowedCount = (automod.allowed_links || []).length;
  const nativePresets = automod.native_presets?.length ? automod.native_presets.join(", ") : "None";

  const desc = stripIndent`
    ❯ **Preset**: ${automod.preset || "None"}
    ❯ **Max Lines**: ${automod.max_lines || "Off"}
    ❯ **Max Mentions**: ${automod.max_mentions || "Off"} users / ${automod.max_role_mentions || "Off"} roles
    ❯ **Anti-Massmention**: ${automod.anti_massmention > 0 ? `${automod.anti_massmention}+ mentions` : "✕"}
    ❯ **Anti-Attachment**: ${automod.anti_attachments ? "✓" : "✕"}
    ❯ **Anti-Links**: ${automod.anti_links ? `✓ (${allowedCount} allowed domains)` : "✕"}
    ❯ **Anti-Invites**: ${automod.anti_invites ? "✓" : "✕"}
    ❯ **Anti-Spam**: ${automod.anti_spam ? "✓" : "✕"}
    ❯ **Anti-Ghostping**: ${automod.anti_ghostping ? "✓" : "✕"}
    ❯ **Duplicates / Caps / Zalgo**: ${automod.duplicates ? "✓" : "✕"} / ${automod.caps ? "✓" : "✕"} / ${automod.zalgo ? "✓" : "✕"}
  `;

  const embed = new EmbedBuilder()
    .setAuthor({ name: "Automod Configuration", iconURL: guild.iconURL() })
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setDescription(desc)
    .addFields(
      { name: "Log Channel", value: logChannel, inline: true },
      { name: "Warning Limit", value: String(warnLimit), inline: true },
      { name: "Action", value: warnAction, inline: true },
      { name: "Debug", value: automod.debug ? "✓" : "✕", inline: true },
      { name: "Min Account Age", value: `${automod.min_account_age_days || 0} day(s)`, inline: true },
      {
        name: "Anti-Raid",
        value: automod.raid?.enabled ? `${automod.raid.joins} joins / ${automod.raid.window}s` : "✕",
        inline: true,
      },
      { name: "Native Presets", value: nativePresets, inline: true },
      { name: "Ignored Roles/Channels", value: `${(automod.ignored_roles || []).length} / ${(automod.ignored_channels || []).length}`, inline: true }
    );

  return { embeds: [embed] };
}

async function setStrikes(settings, strikes) {
  const limit = Number.parseInt(strikes, 10);
  settings.max_warn.limit = limit;
  settings.automod.strikes = limit;
  await settings.save();
  return `Configuration saved! Warning limit (automod + manual warns) is set to ${limit}`;
}

async function setAction(settings, guild, action) {
  if (action === "TIMEOUT") {
    if (!guild.members.me.permissions.has("ModerateMembers")) {
      return "I do not permission to timeout members";
    }
  }

  if (action === "KICK") {
    if (!guild.members.me.permissions.has("KickMembers")) {
      return "I do not have permission to kick members";
    }
  }

  if (action === "BAN") {
    if (!guild.members.me.permissions.has("BanMembers")) {
      return "I do not have permission to ban members";
    }
  }

  settings.max_warn.action = action;
  settings.automod.action = action;
  await settings.save();
  await syncNativeAutomod(guild, settings).catch(() => {});
  return `Configuration saved! Warning action (automod + manual warns) is set to ${action}`;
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
    if (channel) channels.push(channel.toString());
  }

  return `Whitelisted channels: ${channels.join(", ")}`;
}

async function whiteListAdd(guild, settings, channelId) {
  const whitelist = settings.automod.wh_channels || (settings.automod.wh_channels = []);
  if (whitelist.includes(channelId)) return "Channel is already whitelisted";
  whitelist.push(channelId);
  await settings.save();
  await syncNativeAutomod(guild, settings).catch(() => {});
  return `Channel whitelisted!`;
}

async function whiteListRemove(guild, settings, channelId) {
  const whitelist = settings.automod.wh_channels || [];
  if (!whitelist.includes(channelId)) return "Channel is not whitelisted";
  whitelist.splice(whitelist.indexOf(channelId), 1);
  await settings.save();
  await syncNativeAutomod(guild, settings).catch(() => {});
  return `Channel removed from whitelist!`;
}
