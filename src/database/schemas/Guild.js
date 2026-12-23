const mongoose = require("mongoose");
const { CACHE_SIZE, PREFIX_COMMANDS, STATS } = require("@root/config.js");
const FixedSizeMap = require("fixedsize-map");
const { getUser } = require("./User");

const cache = new FixedSizeMap(CACHE_SIZE.GUILDS);
const ESCALATION_ACTIONS = ["TIMEOUT", "TEMPBAN", "KICK", "SOFTBAN", "BAN", "BANISH"];

const Schema = new mongoose.Schema({
  _id: String,
  data: {
    name: String,
    region: String,
    owner: { type: String, ref: "users" },
    joinedAt: Date,
    leftAt: Date,
    bots: { type: Number, default: 0 },
  },
  prefix: { type: String, default: PREFIX_COMMANDS.DEFAULT_PREFIX },
  stats: {
    enabled: Boolean,
    xp: {
      message: { type: String, default: STATS.DEFAULT_LVL_UP_MSG },
      channel: String,
    },
  },
  ticket: {
    log_channel: String,
    limit: { type: Number, default: 10 },
    categories: [
      {
        _id: false,
        name: String,
        staff_roles: [String],
      },
    ],
  },
  automod: {
    preset: String,
    debug: { type: Boolean, default: false },
    strikes: { type: Number, default: 10 },
    action: { type: String, enum: ESCALATION_ACTIONS, default: "TIMEOUT" },
    wh_channels: { type: [String], default: [] },
    anti_attachments: { type: Boolean, default: false },
    anti_invites: { type: Boolean, default: false },
    anti_links: { type: Boolean, default: false },
    anti_spam: { type: Boolean, default: false },
    anti_ghostping: { type: Boolean, default: false },
    anti_massmention: { type: Number, default: 0 },
    max_lines: { type: Number, default: 0 },
    max_mentions: { type: Number, default: 0 },
    max_role_mentions: { type: Number, default: 0 },
    badwords: { type: [String], default: [] },
    allowed_links: { type: [String], default: [] },
    ignored_roles: { type: [String], default: [] },
    ignored_channels: { type: [String], default: [] },
    protected_roles: { type: [String], default: [] },
    link_sensitivity: { type: String, enum: ["low", "medium", "high"], default: "medium" },
    min_account_age_days: { type: Number, default: 0 },
    duplicates: { type: Boolean, default: false },
    caps: { type: Boolean, default: false },
    zalgo: { type: Boolean, default: false },
    native_presets: { type: [String], default: [] },
    raid: {
      enabled: { type: Boolean, default: false },
      window: { type: Number, default: 60 },
      joins: { type: Number, default: 10 },
    },
    forum_posts: [
      {
        _id: false,
        channel_id: { type: String, required: true },
        enabled: { type: Boolean, default: true },
        media_only: { type: Boolean, default: false },
        min_tags: { type: Number, default: 0 },
        require_approval: { type: Boolean, default: false },
        title_min: { type: Number, default: 0 },
        title_max: { type: Number, default: 0 },
        pending_tag: { type: String, default: "" },
        approved_tag: { type: String, default: "" },
        rejected_tag: { type: String, default: "" },
        solved_tag: { type: String, default: "" },
        archived_tag: { type: String, default: "" },
        slowmode: { type: Number, default: 0 },
        auto_archive_hours: { type: Number, default: 0 },
        duplicate_posts: { type: Boolean, default: false },
        duplicate_grace_minutes: { type: Number, default: 60 },
        rules: {
          badwords: { type: Boolean, default: false },
          links: { type: Boolean, default: false },
          invites: { type: Boolean, default: false },
          spam: { type: Boolean, default: false },
          attachments: { type: Boolean, default: false },
          duplicates: { type: Boolean, default: false },
          caps: { type: Boolean, default: false },
          zalgo: { type: Boolean, default: false },
          mentions: { type: Boolean, default: false },
          lines: { type: Boolean, default: false },
        },
      },
    ],
  },
  // New pool-specific ladders. `default: undefined` keeps legacy guild docs distinguishable
  // so getSettings() can perform the one-time legacy migration on read.
  // Defaults for fresh guilds are derived from legacy max_warn/automod defaults:
  // manual: 10 → TIMEOUT (1h), automod: 10 → TIMEOUT (1h).
  manual_escalation: {
    type: [{ _id: false, limit: Number, action: String, duration: String }],
    default: undefined,
  },
  automod_escalation: {
    type: [{ _id: false, limit: Number, action: String, duration: String }],
    default: undefined,
  },
  // Deprecated legacy ladder/limit fields (kept readable, mirrored by compatibility commands only).
  warn_escalation: [
    {
      _id: false,
      limit: Number,
      action: { type: String, enum: ESCALATION_ACTIONS },
      duration: String,
    },
  ],
  channel_rules: [
    {
      _id: false,
      channel_id: { type: String, required: true },
      media_only: { type: Boolean, default: false },
      no_links: { type: Boolean, default: false },
      exempt_roles: { type: [String], default: [] },
      sticky: {
        auto_enabled: { type: Boolean, default: true },
        content: { type: String, default: "" },
        message_id: { type: String, default: null },
      },
    },
  ],
  lockdown_channels: { type: [String], default: [] },
  lockdown: {
    active: { type: Boolean, default: false },
    immune_channels: { type: [String], default: [] },
    immune_roles: { type: [String], default: [] },
    snapshots: [
      {
        _id: false,
        channel_id: String,
        previous: { type: String, enum: ["allow", "deny", "inherit"], default: "inherit" },
        overwrites: [
          {
            _id: false,
            target_id: String,
            target_type: { type: String, enum: ["role", "member"], default: "role" },
            permission: String,
            previous: { type: String, enum: ["allow", "deny", "inherit"], default: "inherit" },
          },
        ],
      },
    ],
  },
  invite: {
    tracking: Boolean,
    ranks: [
      {
        invites: { type: Number, required: true },
        _id: { type: String, required: true },
      },
    ],
  },
  quotes_channel_id: String,
  modlog_channel: String,
  msglog_channels: { type: [String], default: [] },
  message_log: {
    channel_id: String,
    mode: { type: String, enum: ["TEXT", "ATTACHMENTS", "BOTH"], default: "BOTH" },
  },
  mod_roles: { type: [String], default: [] },
  forum_review_nudges: [
    {
      _id: false,
      thread_id: { type: String, required: true },
      nudged_at: { type: Date, default: Date.now },
    },
  ],
  channel_autodelete: [
    {
      _id: false,
      channel_id: String,
      interval: { type: Number, default: 60 },
      target: { type: String, enum: ["HUMANS", "BOTS", "BOTH"], default: "BOTH" },
    },
  ],
  // Deprecated legacy max-warning fields (kept readable for compatibility).
  max_warn: {
    action: {
      type: String,
      enum: ESCALATION_ACTIONS,
      default: "TIMEOUT",
    },
    limit: { type: Number, default: 10 },
  },
  counters: [
    {
      _id: false,
      counter_type: String,
      name: String,
      channel_id: String,
    },
  ],
  autorole: String,
  autoroles: [
    {
      _id: false,
      role_id: { type: String, required: true },
      condition: { type: String, enum: ["ALL", "HUMAN", "BOT", "BOOSTER"], default: "ALL" },
      enabled: { type: Boolean, default: true },
    },
  ],
  welcome: {
    enabled: { type: Boolean, default: false },
    channel_id: String,
    messages: { type: [String], default: [] },
    embed: { type: Boolean, default: true },
    ignore_bots: { type: Boolean, default: true },
  },
  reaction_roles: {
    enabled: { type: Boolean, default: false },
  },
  banish_role: String,
  suggestions: {
    enabled: Boolean,
    channel_id: String,
    approved_channel: String,
    rejected_channel: String,
    staff_roles: [String],
  },
  tempvoice: {
    hubs: [
      {
        _id: false,
        channel_id: String,
        category_id: String,
        creator_roles: { type: [String], default: [] },
        manager_roles: { type: [String], default: [] },
        blocked_roles: { type: [String], default: [] },
        deny_timeout: { type: Boolean, default: true },
        deny_muted: { type: Boolean, default: true },
        name_template: { type: String, default: "{nickname}'s room" },
        default_limit: { type: Number, default: 0 },
        default_bitrate: { type: Number, default: 64000 },
        default_region: { type: String, default: "auto" },
        empty_delay: { type: Number, default: 2 },
        max_rooms: { type: Number, default: 1 },
        owner_leave: { type: String, enum: ["TRANSFER", "CLAIM", "DELETE"], default: "TRANSFER" },
      },
    ],
  },
});

const Model = mongoose.model("guild", Schema);

module.exports = {
  /**
   * @param {import('discord.js').Guild} guild
   */
  getSettings: async (guild) => {
    if (!guild) throw new Error("Guild is undefined");
    if (!guild.id) throw new Error("Guild Id is undefined");

    const cached = cache.get(guild.id);
    if (cached) return cached;

    let guildData = await Model.findById(guild.id);
    let shouldSave = false;

    if (!guildData) {
      // save owner details
      guild
        .fetchOwner()
        .then(async (owner) => {
          const userDb = await getUser(owner);
          await userDb.save();
        })
        .catch((ex) => {});

      // create a new guild model
      guildData = new Model({
        _id: guild.id,
        data: {
          name: guild.name,
          region: guild.preferredLocale,
          owner: guild.ownerId,
          joinedAt: guild.joinedAt,
        },
      });
      shouldSave = true;
    } else if (guildData.prefix !== PREFIX_COMMANDS.DEFAULT_PREFIX) {
      // this bot uses a fixed prefix - keep existing guild documents in sync
      guildData.prefix = PREFIX_COMMANDS.DEFAULT_PREFIX;
      shouldSave = true;
    }

    // One-time legacy ladder migration on read (warn_escalation/max_warn/automod.strikes/action).
    const { normalizeGuildLadders } = require("@helpers/WarnSystem");
    if (normalizeGuildLadders(guildData)) shouldSave = true;

    if (shouldSave) await guildData.save();
    cache.add(guild.id, guildData);
    return guildData;
  },
};
