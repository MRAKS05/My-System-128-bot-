const mongoose = require("mongoose");
const { CACHE_SIZE } = require("@root/config.js");
const FixedSizeMap = require("fixedsize-map");

const cache = new FixedSizeMap(CACHE_SIZE.MEMBERS);

const ReqString = {
  type: String,
  required: true,
};

const Schema = new mongoose.Schema(
  {
    guild_id: ReqString,
    member_id: ReqString,
    strikes: { type: Number, default: 0 },
    // Deprecated legacy shared warning counter (kept only for lazy migration compatibility)
    warnings: { type: Number, default: 0 },
    manual_warnings: { type: Number, default: 0 },
    automod_warnings: { type: Number, default: 0 },
    manual_escalation_applied: { type: Number, default: 0 },
    automod_escalation_applied: { type: Number, default: 0 },
    afk: {
      reason: String,
      since: Date,
    },
    afk_pings: [
      {
        _id: false,
        author_id: String,
        channel_id: String,
        message_id: String,
        created_at: Date,
      },
    ],
    nickname_last_changed: Date,
    invite_data: {
      inviter: String,
      code: String,
      tracked: { type: Number, default: 0 },
      fake: { type: Number, default: 0 },
      left: { type: Number, default: 0 },
      added: { type: Number, default: 0 },
    },
  },
  {
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  }
);

const Model = mongoose.model("members", Schema);

/**
 * Reconstruct pool counters from existing logs for legacy documents that only
 * had the shared `warnings` field. Runs before the member is cached.
 * @param {object} member
 * @param {number} legacyWarnings
 */
async function migrateLegacyWarnings(member, legacyWarnings) {
  try {
    const { getWarningLogs } = require("./ModLog");
    const { getAutoModLogs } = require("./AutomodLogs");
    const manualLogs = await getWarningLogs(member.guild_id, member.member_id).catch(() => []);
    const automodLogs = await getAutoModLogs(member.guild_id, member.member_id).catch(() => []);
    const manual = manualLogs.length;
    const automod = automodLogs.reduce((sum, log) => sum + Number(log.strikes || 0), 0);

    member.manual_warnings = manual > 0 || automod > 0 ? manual : legacyWarnings;
    member.automod_warnings = automod;
    member.manual_escalation_applied = 0;
    member.automod_escalation_applied = 0;
    // Zero legacy field so the one-time migration is idempotent even when counters are cleared later.
    member.warnings = 0;
    await member.save();
  } catch (ex) {
    try {
      const { error } = require("@helpers/Logger");
      error("migrateLegacyWarnings", ex);
    } catch {
      // ignore logging failures
    }
  }
}

module.exports = {
  getMember: async (guildId, memberId) => {
    const key = `${guildId}|${memberId}`;
    if (cache.contains(key)) return cache.get(key);

    let member = await Model.findOne({ guild_id: guildId, member_id: memberId });
    if (!member) {
      member = new Model({
        guild_id: guildId,
        member_id: memberId,
      });
    } else {
      const legacyWarnings = Number(member.warnings || 0);
      const manual = Number(member.manual_warnings || 0);
      const automod = Number(member.automod_warnings || 0);
      if (legacyWarnings > 0 && manual === 0 && automod === 0) {
        await migrateLegacyWarnings(member, legacyWarnings);
      }
    }

    cache.add(key, member);
    return member;
  },

  getInvitesLb: async (guildId, limit = 10) =>
    Model.aggregate([
      { $match: { guild_id: guildId } },
      {
        $project: {
          member_id: "$member_id",
          invites: {
            $subtract: [
              { $add: ["$invite_data.tracked", "$invite_data.added"] },
              { $add: ["$invite_data.left", "$invite_data.fake"] },
            ],
          },
        },
      },
      { $match: { invites: { $gt: 0 } } },
      { $sort: { invites: -1 } },
      { $limit: limit },
    ]),
};
