const { ApplicationCommandOptionType, EmbedBuilder, ChannelType } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");
const { resolveRoles, resolveChannels } = require("@helpers/AutomodParsing");

const CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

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
      { trigger: "role add|remove <role>, <role>", description: "ignore or unignore roles (comma-separated)" },
      { trigger: "channel add|remove <channel>, <channel>", description: "ignore or unignore channels (comma-separated)" },
      { trigger: "list", description: "list ignored roles and channels" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "roleadd",
        description: "ignore roles",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          { name: "role", description: "a role to ignore", type: ApplicationCommandOptionType.Role, required: false },
          {
            name: "roles",
            description: "more roles: mentions, IDs or names separated by commas",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
        ],
      },
      {
        name: "roleremove",
        description: "stop ignoring roles",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          { name: "role", description: "a role to unignore", type: ApplicationCommandOptionType.Role, required: false },
          {
            name: "roles",
            description: "more roles: mentions, IDs or names separated by commas",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
        ],
      },
      {
        name: "channeladd",
        description: "ignore channels",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "a channel to ignore",
            type: ApplicationCommandOptionType.Channel,
            required: false,
            channelTypes: CHANNEL_TYPES,
          },
          {
            name: "channels",
            description: "more channels: mentions, IDs or names separated by commas",
            type: ApplicationCommandOptionType.String,
            required: false,
          },
        ],
      },
      {
        name: "channelremove",
        description: "stop ignoring channels",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "a channel to unignore",
            type: ApplicationCommandOptionType.Channel,
            required: false,
            channelTypes: CHANNEL_TYPES,
          },
          {
            name: "channels",
            description: "more channels: mentions, IDs or names separated by commas",
            type: ApplicationCommandOptionType.String,
            required: false,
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
    } else {
      const raw = args.slice(2).join(" ").trim();
      if (!raw) return message.safeReply("Provide a role/channel mention, ID or name (comma-separated for multiple).");
      const field = type === "role" ? "ignored_roles" : "ignored_channels";
      const resolved = type === "role" ? resolveRoles(message.guild, raw) : resolveChannels(message.guild, raw);
      if (!resolved.found.length) {
        return message.safeReply(`No ${type} found matching: ${resolved.missing.join(", ")}`);
      }
      response = await changeIgnored(
        message.guild,
        data.settings,
        field,
        resolved.found.map((entry) => entry.id),
        action === "add",
        resolved.missing
      );
    }

    await syncNativeAutomod(message.guild, data.settings).catch(() => {});
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    let response;

    if (sub === "list") {
      response = listIgnored(interaction.guild, data.settings);
    } else {
      const isRole = sub === "roleadd" || sub === "roleremove";
      const add = sub === "roleadd" || sub === "channeladd";
      const field = isRole ? "ignored_roles" : "ignored_channels";
      const picked = isRole ? interaction.options.getRole("role") : interaction.options.getChannel("channel");
      const raw = interaction.options.getString("roles") || interaction.options.getString("channels");

      const ids = [];
      let missing = [];
      if (picked) ids.push(picked.id);
      if (raw) {
        const resolved = isRole ? resolveRoles(interaction.guild, raw) : resolveChannels(interaction.guild, raw);
        ids.push(...resolved.found.map((entry) => entry.id));
        missing = resolved.missing;
      }
      const uniqueIds = [...new Set(ids)];
      if (!uniqueIds.length) {
        response = missing.length
          ? `No ${isRole ? "role" : "channel"} found matching: ${missing.join(", ")}`
          : `Provide a ${isRole ? "role" : "channel"}.`;
      } else {
        response = await changeIgnored(interaction.guild, data.settings, field, uniqueIds, add, missing);
      }
    }

    await syncNativeAutomod(interaction.guild, data.settings).catch(() => {});
    await interaction.followUp(response);
  },
};

async function changeIgnored(guild, settings, field, ids, add, missing = []) {
  const list = Array.isArray(settings.automod[field]) ? settings.automod[field] : (settings.automod[field] = []);
  const changed = [];

  for (const id of ids) {
    const index = list.indexOf(id);
    if (add) {
      if (index >= 0) continue;
      list.push(id);
      changed.push(id);
    } else {
      if (index < 0) continue;
      list.splice(index, 1);
      changed.push(id);
    }
  }

  if (changed.length) await settings.save();
  const mention = (id) => (field === "ignored_roles" ? `<@&${id}>` : `<#${id}>`);
  const lines = [
    `\`SYSTEM 128 // AUTOMOD SCOPE UPDATED\` — ${add ? "ignored" : "unignored"}: ${
      changed.map(mention).join(", ") || "none"
    }`,
  ];
  const already = ids.filter((id) => !changed.includes(id));
  if (already.length) lines.push(`${add ? "Already ignored" : "Not ignored"}: ${already.map(mention).join(", ")}`);
  if (missing.length) lines.push(`Not found: ${missing.join(", ")}`);
  return lines.join("\n");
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
