const { ApplicationCommandOptionType, EmbedBuilder, ChannelType } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "ignore",
  description: "manage roles and channels ignored by automod",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 1,
    usage: "<role|channel> <add|remove|list> [target]",
    subcommands: [
      { trigger: "role add|remove <role>", description: "ignore or unignore a role" },
      { trigger: "channel add|remove <channel>", description: "ignore or unignore a channel" },
      { trigger: "list", description: "list ignored roles and channels" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "roleadd",
        description: "ignore a role",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          { name: "role", description: "the role to ignore", type: ApplicationCommandOptionType.Role, required: true },
        ],
      },
      {
        name: "roleremove",
        description: "stop ignoring a role",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          { name: "role", description: "the role to unignore", type: ApplicationCommandOptionType.Role, required: true },
        ],
      },
      {
        name: "channeladd",
        description: "ignore a channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "the channel to ignore",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
        ],
      },
      {
        name: "channelremove",
        description: "stop ignoring a channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "the channel to unignore",
            type: ApplicationCommandOptionType.Channel,
            required: true,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
        ],
      },
      {
        name: "list",
        description: "list ignored roles and channels",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const type = (args[0] || "").toLowerCase();
    const action = (args[1] || "").toLowerCase();
    let response;

    if (type === "list" || action === "list") {
      response = listIgnored(message.guild, data.settings);
    } else if (!["role", "channel"].includes(type)) {
      response = "Invalid usage. Use `role`, `channel` or `list`.";
    } else if (!["add", "remove"].includes(action)) {
      response = "Invalid action. Use `add` or `remove`.";
    } else if (type === "role") {
      const query = args.slice(2).join(" ").trim();
      if (!query) return message.safeReply("Provide a role name or mention.");
      const role = message.guild.findMatchingRoles(query)[0];
      if (!role) return message.safeReply(`No role found matching ${query}`);
      response = await changeIgnored(data.settings, "ignored_roles", role.id, action === "add");
    } else {
      const query = args.slice(2).join(" ").trim();
      if (!query) return message.safeReply("Provide a channel name or mention.");
      const channel = message.guild.findMatchingChannels(query)[0];
      if (!channel) return message.safeReply(`No channel found matching ${query}`);
      response = await changeIgnored(data.settings, "ignored_channels", channel.id, action === "add");
    }

    await syncNativeAutomod(message.guild, data.settings).catch(() => {});
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    let response;

    if (sub === "list") {
      response = listIgnored(interaction.guild, data.settings);
    } else if (sub === "roleadd" || sub === "roleremove") {
      const role = interaction.options.getRole("role");
      response = await changeIgnored(data.settings, "ignored_roles", role.id, sub === "roleadd");
    } else {
      const channel = interaction.options.getChannel("channel");
      response = await changeIgnored(data.settings, "ignored_channels", channel.id, sub === "channeladd");
    }

    await syncNativeAutomod(interaction.guild, data.settings).catch(() => {});
    await interaction.followUp(response);
  },
};

async function changeIgnored(settings, field, id, add) {
  const list = settings.automod[field] || [];
  const index = list.indexOf(id);

  if (add) {
    if (index >= 0) return "That entry is already ignored.";
    list.push(id);
  } else {
    if (index < 0) return "That entry is not ignored.";
    list.splice(index, 1);
  }

  settings.automod[field] = list;
  await settings.save();
  return `\`SYSTEM 128 // AUTOMOD SCOPE UPDATED\` — ${add ? "ignored" : "unignored"} <${id}>.`;
}

function listIgnored(guild, settings) {
  const roles = (settings.automod.ignored_roles || []).map((id) => `<@&${id}>`);
  const channels = (settings.automod.ignored_channels || []).map((id) => `<#${id}>`);

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setAuthor({ name: `Automod · Ignored Entries`, iconURL: guild.iconURL() })
    .addFields(
      { name: "Roles", value: roles.join(", ").slice(0, 1024) || "None" },
      { name: "Channels", value: channels.join(", ").slice(0, 1024) || "None" }
    );

  return { embeds: [embed] };
}
