const { ApplicationCommandOptionType } = require("discord.js");
const { resolveChannels } = require("@helpers/AutomodParsing");
const ForumPosts = require("@helpers/ForumPosts");

const CHOICES_ON_OFF = [
  { name: "ON", value: "ON" },
  { name: "OFF", value: "OFF" },
];

const CHOICES_TAG_FIELD = [
  { name: "pending", value: "pending" },
  { name: "approved", value: "approved" },
  { name: "rejected", value: "rejected" },
  { name: "solved", value: "solved" },
];

const CHOICES_RULE = ForumPosts.RULE_KEYS.map((key) => ({ name: key, value: key }));

const CHANNEL_OPTION = {
  name: "channel",
  description: "forum or media channel",
  type: ApplicationCommandOptionType.Channel,
  channelTypes: ForumPosts.FORUM_TYPES,
  required: true,
};

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "postconfig",
  description: "configure forum post automod and moderation rules per forum channel",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    aliases: ["forumconfig", "postcfg"],
    minArgsCount: 1,
    usage: "<subcommand> [args]",
    subcommands: [
      { trigger: "list", description: "list configured forum channels" },
      { trigger: "add <channel>", description: "manage a forum channel (all rules start off)" },
      { trigger: "remove <channel>", description: "stop managing a forum channel" },
      { trigger: "enable <channel> <on|off>", description: "enable or disable the forum post system for a channel" },
      { trigger: "media <channel> <on|off>", description: "require media (image/video/link) in new posts" },
      { trigger: "tags <channel> <min>", description: "require at least N tags on new posts (0 disables)" },
      { trigger: "approval <channel> <on|off>", description: "hold new posts for moderator approval" },
      { trigger: "tag <channel> <pending|approved|rejected|solved> <tag|off>", description: "set a review/solved tag by name or id" },
      { trigger: "title <channel> <min> <max>", description: "set title length limits (0 disables)" },
      { trigger: "slowmode <channel> <seconds|off>", description: "set default slowmode on new posts" },
      { trigger: "autoclose <channel> <hours|off>", description: "auto-close posts after inactivity" },
      { trigger: "rule <channel> <rule> <on|off>", description: "toggle a forum post automod rule" },
      { trigger: "rules <channel>", description: "list the forum post automod rules for a channel" },
      { trigger: "duplicates <channel> <on|off>", description: "toggle duplicate post detection for a channel" },
      { trigger: "duplicatewindow <channel> <hours>", description: "set duplicate post lookback window (0 = all time)" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "list",
        description: "list configured forum channels",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "add",
        description: "manage a forum channel (all rules start off)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [CHANNEL_OPTION],
      },
      {
        name: "remove",
        description: "stop managing a forum channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [CHANNEL_OPTION],
      },
      {
        name: "enable",
        description: "enable or disable the forum post system for a channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "status",
            description: "ON or OFF",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "media",
        description: "require media in new posts",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "status",
            description: "ON or OFF",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "tags",
        description: "require a minimum number of tags on new posts",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "min",
            description: "minimum applied tags (0 disables)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 25,
          },
        ],
      },
      {
        name: "approval",
        description: "hold new posts for moderator approval",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "status",
            description: "ON or OFF",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "tag",
        description: "set a review or solved tag for this forum",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "field",
            description: "which tag to set",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_TAG_FIELD,
          },
          {
            name: "tag",
            description: "tag name or id, or off to clear",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "title",
        description: "set title length limits for new posts",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "min",
            description: "minimum title length (0 disables)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 100,
          },
          {
            name: "max",
            description: "maximum title length (0 disables)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 100,
          },
        ],
      },
      {
        name: "slowmode",
        description: "set default slowmode on new posts",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "seconds",
            description: "slowmode in seconds (0 disables, max 21600)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 21600,
          },
        ],
      },
      {
        name: "autoclose",
        description: "auto-close posts after inactivity",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "hours",
            description: "inactivity hours before close (0 disables)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 8760,
          },
        ],
      },
      {
        name: "rule",
        description: "toggle a forum post automod rule for a channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "rule",
            description: "rule to toggle",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_RULE,
          },
          {
            name: "status",
            description: "ON or OFF",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "rules",
        description: "list automod rule toggles for a channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [CHANNEL_OPTION],
      },
      {
        name: "duplicates",
        description: "toggle duplicate post detection for a channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "status",
            description: "ON or OFF",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "duplicatewindow",
        description: "set duplicate post lookback window",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "hours",
            description: "lookback hours (0 = all time, max 8760)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 8760,
          },
        ],
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "").toLowerCase();
    const settings = data.settings;
    let response;

    if (sub === "list") {
      response = listConfigs(message.guild, settings);
    } else if (sub === "add" || sub === "remove") {
      const raw = args.slice(1).join(" ").trim();
      if (!raw) return message.safeReply("Provide a forum channel mention, ID or name.");
      const resolved = resolveChannels(message.guild, raw, ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${raw}`);
      response = await addOrRemove(resolved.found[0], settings, sub === "add");
    } else if (sub === "enable" || sub === "media" || sub === "approval") {
      if (args.length < 3) return message.safeReply(`Usage: \`${data.prefix}postconfig ${sub} <channel> <on|off>\``);
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const boolValue = parseOnOff(args[2]);
      if (boolValue === null) return message.safeReply("Status must be `on` or `off`.");
      const field = sub === "enable" ? "enabled" : sub === "media" ? "media_only" : "require_approval";
      response = await editConfig(resolved.found[0], settings, field, boolValue);
    } else if (sub === "tags") {
      if (args.length < 3) return message.safeReply(`Usage: \`${data.prefix}postconfig tags <channel> <min>\``);
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const min = Number.parseInt(args[2], 10);
      if (!Number.isInteger(min) || min < 0 || min > 25)
        return message.safeReply("Minimum tags must be a number between 0 and 25.");
      response = await editConfig(resolved.found[0], settings, "min_tags", min);
    } else if (sub === "tag") {
      if (args.length < 4)
        return message.safeReply(
          `Usage: \`${data.prefix}postconfig tag <channel> <pending|approved|rejected|solved> <tag|off>\``
        );
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const field = String(args[2] || "").toLowerCase();
      if (!["pending", "approved", "rejected", "solved"].includes(field))
        return message.safeReply("Tag field must be `pending`, `approved`, `rejected` or `solved`.");
      const value = args.slice(3).join(" ").trim();
      response = await editTag(resolved.found[0], settings, field, value);
    } else if (sub === "title") {
      if (args.length < 4)
        return message.safeReply(`Usage: \`${data.prefix}postconfig title <channel> <min> <max>\``);
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const min = Number.parseInt(args[2], 10);
      const max = Number.parseInt(args[3], 10);
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 0 || min > 100 || max > 100)
        return message.safeReply("Title limits must be numbers between 0 and 100 (0 disables).");
      response = await editConfig(resolved.found[0], settings, "title_min", min, { title_max: max });
    } else if (sub === "slowmode") {
      if (args.length < 3)
        return message.safeReply(`Usage: \`${data.prefix}postconfig slowmode <channel> <seconds|off>\``);
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const rawSeconds = String(args[2] || "").toLowerCase();
      const seconds = rawSeconds === "off" ? 0 : Number.parseInt(rawSeconds, 10);
      if (!Number.isInteger(seconds) || seconds < 0 || seconds > 21600)
        return message.safeReply("Slowmode must be `off` or seconds between 0 and 21600.");
      response = await editConfig(resolved.found[0], settings, "slowmode", seconds);
    } else if (sub === "autoclose") {
      if (args.length < 3)
        return message.safeReply(`Usage: \`${data.prefix}postconfig autoclose <channel> <hours|off>\``);
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const rawHours = String(args[2] || "").toLowerCase();
      const hours = rawHours === "off" ? 0 : Number.parseInt(rawHours, 10);
      if (!Number.isInteger(hours) || hours < 0 || hours > 8760)
        return message.safeReply("Auto-close must be `off` or hours between 0 and 8760.");
      response = await editConfig(resolved.found[0], settings, "auto_archive_hours", hours);
    } else if (sub === "rule") {
      if (args.length < 4)
        return message.safeReply(`Usage: \`${data.prefix}postconfig rule <channel> <rule> <on|off>\``);
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const rule = String(args[2] || "").toLowerCase();
      if (!ForumPosts.RULE_KEYS.includes(rule))
        return message.safeReply(`Unknown rule. Available: ${ForumPosts.RULE_KEYS.join(", ")}`);
      const boolValue = parseOnOff(args[3]);
      if (boolValue === null) return message.safeReply("Status must be `on` or `off`.");
      response = await editRule(resolved.found[0], settings, rule, boolValue);
    } else if (sub === "rules") {
      if (args.length < 2) return message.safeReply(`Usage: \`${data.prefix}postconfig rules <channel>\``);
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      response = await showRules(resolved.found[0], settings);
    } else if (sub === "duplicates") {
      if (args.length < 3)
        return message.safeReply(`Usage: \`${data.prefix}postconfig duplicates <channel> <on|off>\``);
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const boolValue = parseOnOff(args[2]);
      if (boolValue === null) return message.safeReply("Status must be `on` or `off`.");
      response = await editConfig(resolved.found[0], settings, "duplicate_posts", boolValue);
    } else if (sub === "duplicatewindow") {
      if (args.length < 3)
        return message.safeReply(`Usage: \`${data.prefix}postconfig duplicatewindow <channel> <hours>\``);
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const hours = String(args[2]).toLowerCase() === "off" ? 0 : Number.parseInt(args[2], 10);
      if (!Number.isInteger(hours) || hours < 0 || hours > 8760)
        return message.safeReply("Window must be hours between 0 and 8760 (0 = all time).");
      response = await editConfig(resolved.found[0], settings, "duplicate_window_hours", hours);
    } else {
      response =
        "Unknown subcommand. Use `list`, `add`, `remove`, `enable`, `media`, `tags`, `approval`, `tag`, `title`, `slowmode`, `autoclose`, `rule`, `rules`, `duplicates` or `duplicatewindow`.";
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;
    let response;

    if (sub === "list") {
      response = listConfigs(interaction.guild, settings);
    } else if (sub === "add" || sub === "remove") {
      response = await addOrRemove(interaction.options.getChannel("channel"), settings, sub === "add");
    } else if (sub === "enable" || sub === "media" || sub === "approval") {
      const field = sub === "enable" ? "enabled" : sub === "media" ? "media_only" : "require_approval";
      const value = interaction.options.getString("status") === "ON";
      response = await editConfig(interaction.options.getChannel("channel"), settings, field, value);
    } else if (sub === "tags") {
      response = await editConfig(
        interaction.options.getChannel("channel"),
        settings,
        "min_tags",
        interaction.options.getInteger("min")
      );
    } else if (sub === "tag") {
      response = await editTag(
        interaction.options.getChannel("channel"),
        settings,
        interaction.options.getString("field"),
        interaction.options.getString("tag")
      );
    } else if (sub === "title") {
      response = await editConfig(
        interaction.options.getChannel("channel"),
        settings,
        "title_min",
        interaction.options.getInteger("min"),
        { title_max: interaction.options.getInteger("max") }
      );
    } else if (sub === "slowmode") {
      response = await editConfig(
        interaction.options.getChannel("channel"),
        settings,
        "slowmode",
        interaction.options.getInteger("seconds")
      );
    } else if (sub === "autoclose") {
      response = await editConfig(
        interaction.options.getChannel("channel"),
        settings,
        "auto_archive_hours",
        interaction.options.getInteger("hours")
      );
    } else if (sub === "rule") {
      response = await editRule(
        interaction.options.getChannel("channel"),
        settings,
        interaction.options.getString("rule"),
        interaction.options.getString("status") === "ON"
      );
    } else if (sub === "rules") {
      response = await showRules(interaction.options.getChannel("channel"), settings);
    } else if (sub === "duplicates") {
      response = await editConfig(
        interaction.options.getChannel("channel"),
        settings,
        "duplicate_posts",
        interaction.options.getString("status") === "ON"
      );
    } else if (sub === "duplicatewindow") {
      response = await editConfig(
        interaction.options.getChannel("channel"),
        settings,
        "duplicate_window_hours",
        interaction.options.getInteger("hours")
      );
    } else {
      response = "Unknown subcommand.";
    }

    await interaction.followUp(response);
  },
};

function parseOnOff(value) {
  const normalized = String(value || "").toLowerCase();
  if (["on", "true", "1", "yes"].includes(normalized)) return true;
  if (["off", "false", "0", "no"].includes(normalized)) return false;
  return null;
}

function listConfigs(guild, settings) {
  const list = settings.automod?.forum_posts || [];
  if (!list.length)
    return ForumPosts.systemLine(
      "FORUM CONFIG",
      "no forum channels are configured for post automod. Use `postconfig add <channel>` to add one."
    );
  const sections = list.map((entry) => {
    const plain = typeof entry.toObject === "function" ? entry.toObject() : entry;
    return ForumPosts.formatForumConfig({ ...ForumPosts.CONFIG_DEFAULTS, ...plain }, guild);
  });
  return `\`SYSTEM 128 // FORUM CONFIG\`\n\n${sections.join("\n\n")}`.slice(0, 1950);
}

async function addOrRemove(channel, settings, add) {
  if (!channel || !ForumPosts.isForumChannel(channel)) return "Please select a Forum or Media channel.";
  if (!Array.isArray(settings.automod.forum_posts)) settings.automod.forum_posts = [];
  const existing = settings.automod.forum_posts.find((entry) => entry.channel_id === channel.id);
  if (add) {
    if (existing) return ForumPosts.systemLine("FORUM CONFIG", `${channel} is already configured.`);
    settings.automod.forum_posts.push({ channel_id: channel.id });
  } else {
    if (!existing) return ForumPosts.systemLine("FORUM CONFIG", `${channel} is not configured.`);
    const index = settings.automod.forum_posts.indexOf(existing);
    if (index >= 0) settings.automod.forum_posts.splice(index, 1);
  }
  settings.markModified("automod.forum_posts");
  await settings.save();
  return add
    ? ForumPosts.systemLine(
        "FORUM CONFIG",
        `${channel} added. All rules are **OFF** by default; toggle them with \`postconfig rule\`, \`media\`, \`tags\`, \`approval\`, \`duplicates\` and view with \`postconfig list\`.`
      )
    : ForumPosts.systemLine("FORUM CONFIG", `${channel} removed from forum post configuration.`);
}

async function editConfig(channel, settings, field, value, extras = {}) {
  if (!channel || !ForumPosts.isForumChannel(channel)) return "Please select a Forum or Media channel.";
  const entry = settings.automod.forum_posts?.find((item) => item.channel_id === channel.id);
  if (!entry)
    return ForumPosts.systemLine("FORUM CONFIG", `${channel} is not configured. Run \`postconfig add ${channel}\` first.`);
  entry[field] = value;
  for (const [key, extraValue] of Object.entries(extras)) entry[key] = extraValue;
  settings.markModified("automod.forum_posts");
  await settings.save();
  return ForumPosts.systemLine("FORUM CONFIG", `updated \`${field}\` for ${channel}.`);
}

async function editRule(channel, settings, rule, value) {
  if (!channel || !ForumPosts.isForumChannel(channel)) return "Please select a Forum or Media channel.";
  const entry = settings.automod.forum_posts?.find((item) => item.channel_id === channel.id);
  if (!entry) return `${channel} is not configured. Run \`postconfig add ${channel}\` first.`;
  if (!ForumPosts.RULE_KEYS.includes(rule)) {
    return `Unknown rule. Available: ${ForumPosts.RULE_KEYS.map((key) => `\`${key}\``).join(", ")}`;
  }
  if (!entry.rules) entry.rules = { ...ForumPosts.RULE_DEFAULTS };
  entry.rules[rule] = value;
  settings.markModified("automod.forum_posts");
  await settings.save();
  return ForumPosts.systemLine("FORUM RULE UPDATED", `${channel} → \`${rule}\` is now **${value ? "ON" : "OFF"}**.`);
}

async function showRules(channel, settings) {
  if (!channel || !ForumPosts.isForumChannel(channel)) return "Please select a Forum or Media channel.";
  const entry = settings.automod.forum_posts?.find((item) => item.channel_id === channel.id);
  if (!entry) return `${channel} is not configured. Run \`postconfig add ${channel}\` first.`;
  const plain = typeof entry.toObject === "function" ? entry.toObject() : entry;
  const rules = { ...ForumPosts.RULE_DEFAULTS, ...(plain.rules || {}) };
  const lines = ForumPosts.RULE_KEYS.map((key) => `- ${key}: ${rules[key] ? "ON" : "OFF"}`);
  return (
    `\`SYSTEM 128 // FORUM RULES\` — ${channel}\n` +
    `Duplicate posts: ${plain.duplicate_posts ? "ON" : "OFF"} (window: ${
      Number(plain.duplicate_window_hours ?? 24) > 0 ? `${plain.duplicate_window_hours}h` : "all time"
    })\n` +
    lines.join("\n")
  );
}

async function editTag(channel, settings, field, rawTag) {
  if (!channel || !ForumPosts.isForumChannel(channel)) return "Please select a Forum or Media channel.";
  const entry = settings.automod.forum_posts?.find((item) => item.channel_id === channel.id);
  if (!entry)
    return ForumPosts.systemLine("FORUM CONFIG", `${channel} is not configured. Run \`postconfig add ${channel}\` first.`);
  const tagField = `${field}_tag`;
  const value = String(rawTag || "").trim();
  if (["off", "none", "clear", ""].includes(value.toLowerCase())) {
    entry[tagField] = "";
    settings.markModified("automod.forum_posts");
    await settings.save();
    return ForumPosts.systemLine("FORUM CONFIG", `cleared the **${field}** tag for ${channel}.`);
  }
  const tag = ForumPosts.resolveForumTag(channel, value);
  if (!tag) {
    const available = (channel.availableTags || []).map((item) => item.name).join(", ") || "none";
    return ForumPosts.systemLine("FORUM CONFIG", `no tag matching \`${value}\` in ${channel}. Available: ${available}`);
  }
  entry[tagField] = tag.id;
  settings.markModified("automod.forum_posts");
  await settings.save();
  return ForumPosts.systemLine("FORUM CONFIG", `set the **${field}** tag for ${channel} to **${tag.name}**.`);
}
