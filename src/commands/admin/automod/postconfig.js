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
  { name: "archived", value: "archived" },
];

const CHOICES_RULE = ForumPosts.RULE_KEYS.map((key) => ({ name: key, value: key }));

const RULE_DESCRIPTIONS = {
  badwords: "blocks configured bad words in the post title and starter message",
  links: "blocks disallowed links using the global automod link policy",
  invites: "blocks Discord invite links in the starter post",
  spam: "blocks repeated characters / spam patterns",
  attachments: "blocks any attachment on new forum posts",
  duplicates: "blocks repeated message content within the same post",
  caps: "blocks posts with excessive capital letters",
  zalgo: "blocks posts with zalgo / corrupted text",
  mentions: "blocks too many user/role mentions or mass mentions",
  lines: "blocks posts with too many lines",
};

const RULE_LIST = ForumPosts.RULE_KEYS.map((key) => `- \`${key}\` — ${RULE_DESCRIPTIONS[key]}`).join("\n");

const HELP_TEXT = [
  "`SYSTEM 128 // POSTCONFIG HELP`",
  "",
  "Every forum channel has its own independent settings. Add a channel first; all rules start **OFF**.",
  "",
  "**Channel management**",
  "- `add <channel>` — start managing this forum (all checks OFF)",
  "- `remove <channel>` — stop managing this forum",
  "- `enable <channel> <on|off>` — master switch for all forum-post handling on this channel",
  "- `list` — show every configured forum and its current settings",
  "",
  "**Post rules**",
  "- `media <channel> <on|off>` — require an image, video, or link in every new post",
  "- `tags <channel> <min>` — require at least N existing forum tags on new posts (0 = off)",
  "- `title <channel> <min> <max>` — require the post title to be between min and max characters (0 = off)",
  "- `slowmode <channel> <seconds|off>` — set a default slowmode on newly created posts",
  "- `autoclose <channel> <hours|off>` — auto-close posts after this many hours of inactivity",
  "- `approval <channel> <on|off>` — post a review panel in each new post (Approve / Reject / Nudge Mods); locked until approved",
  "- `duplicates <channel> <on|off>` — flag duplicate posts in the whole forum; owner is warned, can appeal, then it auto-deletes",
  "- `duplicategrace <channel> <minutes>` — minutes before an unappealed duplicate is auto-deleted (default 60)",
  "- `tag <channel> <pending|approved|rejected|solved|archived> <tag|off>` — choose forum tags; `archived` is applied when posts are archived/closed/rejected/solved",
  "",
  "**Automod rule toggles (new posts only; OFF by default)**",
  RULE_LIST,
  "- `rules <channel>` — show each rule's ON/OFF state and meaning",
  "- `rule <channel> <rule> <on|off>` — turn one rule on or off",
  "",
  "Examples:",
  "`postconfig add #media`",
  "`postconfig approval #media on`",
  "`postconfig duplicates #media on`",
  "`postconfig duplicategrace #media 60`",
  "`postconfig tag #media archived Archived`",
].join("\n");

const SETTING_NOTES = {
  enabled: (v) =>
    v ? "forum post handling is now active for this channel" : "forum post handling is now paused for this channel",
  media_only: (v) =>
    v ? "new posts must include an image, video, or link" : "new posts no longer require media",
  min_tags: (v) => (v > 0 ? `new posts now need at least ${v} tag(s)` : "tag requirement is now off"),
  title_min: (v, extras) =>
    v > 0 || extras.title_max > 0
      ? `new post titles must be ${v}-${extras.title_max || "∞"} characters`
      : "title length limits are now off",
  require_approval: (v) =>
    v
      ? "new posts will be locked and held for moderator approval using the Approve/Reject buttons"
      : "new posts are no longer held for approval",
  slowmode: (v) => (v > 0 ? `new posts will start with a ${v}s slowmode` : "default post slowmode is now off"),
  auto_archive_hours: (v) =>
    v > 0 ? `inactive posts will be auto-closed after ${v} hour(s)` : "auto-close on inactivity is now off",
  duplicate_posts: (v) =>
    v
      ? "duplicate-post detection is ON: matching posts get an owner mention, duplicate link, appeal button, and auto-delete timer (set the timer with `duplicategrace`)"
      : "duplicate-post detection is now OFF",
  duplicate_grace_minutes: (v) =>
    `duplicate posts now get **${v} minute(s)** to be appealed before auto-deletion (moderators are DM'd and warned in the mod log as time runs out)`,
};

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
    minArgsCount: 0,
    usage: "<subcommand> [args]",
    subcommands: [
      { trigger: "help", description: "explain every postconfig setting with examples" },
      { trigger: "list", description: "list configured forum channels and their current settings" },
      { trigger: "add <channel>", description: "start managing a forum channel (all rules start OFF)" },
      { trigger: "remove <channel>", description: "stop managing a forum channel" },
      { trigger: "enable <channel> <on|off>", description: "master switch: pause or resume all forum-post handling for a channel" },
      { trigger: "media <channel> <on|off>", description: "require an image, video, or link in every new post" },
      { trigger: "tags <channel> <min>", description: "require at least N forum tags on new posts (0 = off)" },
      { trigger: "approval <channel> <on|off>", description: "hold new posts locked with a pending tag until a mod approves/rejects" },
      { trigger: "tag <channel> <pending|approved|rejected|solved|archived> <tag|off>", description: "choose which forum tag is applied for each post state" },
      { trigger: "title <channel> <min> <max>", description: "set allowed title length range in characters (0 = off)" },
      { trigger: "slowmode <channel> <seconds|off>", description: "set default slowmode applied to newly created posts" },
      { trigger: "autoclose <channel> <hours|off>", description: "auto-close posts after N hours of inactivity" },
      { trigger: "rule <channel> <rule> <on|off>", description: "toggle one automod rule for new posts (see `rules`)" },
      { trigger: "rules <channel>", description: "show each automod rule's ON/OFF state and what it checks" },
      { trigger: "duplicates <channel> <on|off>", description: "flag duplicate posts anywhere in the channel (whole forum scan)" },
      { trigger: "duplicategrace <channel> <minutes>", description: "minutes before an unappealed duplicate is auto-deleted (default 60)" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "help",
        description: "explain every postconfig setting and show examples",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "list",
        description: "show every configured forum channel and its current settings",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "add",
        description: "start managing a forum channel (all rules start OFF)",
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
        description: "master switch: pause or resume all forum-post handling for this channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "status",
            description: "ON = enable forum post handling, OFF = pause it",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "media",
        description: "require an image, video, or link in every new post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "status",
            description: "ON = posts without media are removed, OFF = no media requirement",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "tags",
        description: "require at least N forum tags on new posts (0 = off)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "min",
            description: "minimum number of applied tags required (0 = off)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 25,
          },
        ],
      },
      {
        name: "approval",
        description: "hold new posts locked with a pending tag until a mod approves or rejects them",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "status",
            description: "ON = hold new posts for review, OFF = publish immediately",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "tag",
        description: "choose which existing forum tag is used for pending/approved/rejected/solved/archived posts",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "field",
            description: "which post state this tag is for",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_TAG_FIELD,
          },
          {
            name: "tag",
            description: "forum tag name or ID, or off to clear",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "title",
        description: "set allowed title length range in characters (0 = off)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "min",
            description: "minimum title length (0 = no minimum)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 100,
          },
          {
            name: "max",
            description: "maximum title length (0 = no maximum)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 100,
          },
        ],
      },
      {
        name: "slowmode",
        description: "set the default slowmode applied to newly created posts",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "seconds",
            description: "slowmode in seconds (0 = off, max 21600)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 21600,
          },
        ],
      },
      {
        name: "autoclose",
        description: "auto-close posts after N hours of inactivity",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "hours",
            description: "hours of inactivity before closing (0 = off)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 8760,
          },
        ],
      },
      {
        name: "rule",
        description: "toggle one automod rule on new posts for this channel",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "rule",
            description: "rule: badwords, links, invites, spam, attachments, duplicates, caps, zalgo, mentions, lines",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_RULE,
          },
          {
            name: "status",
            description: "ON = enforce this rule, OFF = ignore it",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "rules",
        description: "show each automod rule's ON/OFF state and what it checks",
        type: ApplicationCommandOptionType.Subcommand,
        options: [CHANNEL_OPTION],
      },
      {
        name: "duplicates",
        description: "flag duplicate posts anywhere in the channel (scans all active + archived posts)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "status",
            description: "ON = flag matching posts for grace-period appeal, OFF = allow",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: CHOICES_ON_OFF,
          },
        ],
      },
      {
        name: "duplicategrace",
        description: "minutes before an unappealed duplicate is auto-deleted (default 60)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          CHANNEL_OPTION,
          {
            name: "minutes",
            description: "grace period in minutes before auto-deletion (1-10080)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 1,
            max_value: 10080,
          },
        ],
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "").toLowerCase();
    const settings = data.settings;
    let response;

    if (!sub || sub === "help") {
      response = HELP_TEXT.slice(0, 1950);
    } else if (sub === "list") {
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
          `Usage: \`${data.prefix}postconfig tag <channel> <pending|approved|rejected|solved|archived> <tag|off>\``
        );
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const field = String(args[2] || "").toLowerCase();
      if (!["pending", "approved", "rejected", "solved", "archived"].includes(field))
        return message.safeReply("Tag field must be `pending`, `approved`, `rejected`, `solved` or `archived`.");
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
    } else if (sub === "duplicategrace" || sub === "grace") {
      if (args.length < 3)
        return message.safeReply(
          `Usage: \`${data.prefix}postconfig duplicategrace <channel> <minutes>\``
        );
      const resolved = resolveChannels(message.guild, args[1], ForumPosts.FORUM_TYPES);
      if (!resolved.found.length) return message.safeReply(`No forum channel found matching: ${args[1]}`);
      const minutes = Number.parseInt(args[2], 10);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080)
        return message.safeReply("Duplicate grace must be between 1 and 10080 minutes.");
      response = await editConfig(resolved.found[0], settings, "duplicate_grace_minutes", minutes);
    } else {
      response = ForumPosts.systemLine(
        "FORUM CONFIG",
        "unknown subcommand. Run `postconfig help` to see every setting and what it does."
      );
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const settings = data.settings;
    let response;

    if (sub === "help") {
      response = HELP_TEXT.slice(0, 1950);
    } else if (sub === "list") {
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
    } else if (sub === "duplicategrace") {
      response = await editConfig(
        interaction.options.getChannel("channel"),
        settings,
        "duplicate_grace_minutes",
        interaction.options.getInteger("minutes")
      );
    } else {
      response = ForumPosts.systemLine(
        "FORUM CONFIG",
        "unknown subcommand. Run `postconfig help` to see every setting and what it does."
      );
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
        `${channel} added — nothing is enforced yet. All checks and approval are **OFF** by default.\n` +
          `Turn on what you want, for example: \`postconfig approval ${channel} on\`, \`postconfig rule ${channel} badwords on\`, \`postconfig duplicates ${channel} on\`, \`postconfig media ${channel} on\`.\n` +
          `Run \`postconfig list\` to confirm the channel shows **ACTIVE** instead of **IDLE**.`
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
  const note = SETTING_NOTES[field] ? SETTING_NOTES[field](value, extras) : `updated \`${field}\``;
  return ForumPosts.systemLine("FORUM CONFIG", `${channel}: ${note}.`);
}

async function editRule(channel, settings, rule, value) {
  if (!channel || !ForumPosts.isForumChannel(channel)) return "Please select a Forum or Media channel.";
  const entry = settings.automod.forum_posts?.find((item) => item.channel_id === channel.id);
  if (!entry)
    return ForumPosts.systemLine("FORUM CONFIG", `${channel} is not configured. Run \`postconfig add ${channel}\` first.`);
  if (!ForumPosts.RULE_KEYS.includes(rule)) {
    return ForumPosts.systemLine(
      "FORUM CONFIG",
      `unknown rule. Available: ${ForumPosts.RULE_KEYS.map((key) => `\`${key}\``).join(", ")}`
    );
  }
  if (!entry.rules) entry.rules = { ...ForumPosts.RULE_DEFAULTS };
  entry.rules[rule] = value;
  settings.markModified("automod.forum_posts");
  await settings.save();
  return ForumPosts.systemLine(
    "FORUM RULE UPDATED",
    `${channel} → \`${rule}\` is now **${value ? "ON" : "OFF"}** (${RULE_DESCRIPTIONS[rule]}).`
  );
}

async function showRules(channel, settings) {
  if (!channel || !ForumPosts.isForumChannel(channel)) return "Please select a Forum or Media channel.";
  const entry = settings.automod.forum_posts?.find((item) => item.channel_id === channel.id);
  if (!entry)
    return ForumPosts.systemLine("FORUM CONFIG", `${channel} is not configured. Run \`postconfig add ${channel}\` first.`);
  const plain = typeof entry.toObject === "function" ? entry.toObject() : entry;
  const rules = { ...ForumPosts.RULE_DEFAULTS, ...(plain.rules || {}) };
  const lines = ForumPosts.RULE_KEYS.map(
    (key) => `- ${rules[key] ? "ON" : "OFF"} \`${key}\` — ${RULE_DESCRIPTIONS[key]}`
  );
  return (
    `\`SYSTEM 128 // FORUM RULES\` — ${channel}\n` +
    `Duplicate posts: ${
      plain.duplicate_posts
        ? `ON — whoever posts a matching title/starter gets a warning, appeal button, and ${plain.duplicate_grace_minutes || 60} minute grace period before auto-deletion`
        : "OFF"
    }\n` +
    lines.join("\n")
  ).slice(0, 1950);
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
