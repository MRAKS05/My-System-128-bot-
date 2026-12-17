const mongoose = require("mongoose");

const reqString = {
  type: String,
  required: true,
};

const Schema = new mongoose.Schema(
  {
    guild_id: reqString,
    member_id: String,
    reason: String,
    admin: {
      id: reqString,
      tag: reqString,
    },
    type: {
      type: String,
      required: true,
      enum: [
        "PURGE",
        "WARN",
        "TIMEOUT",
        "UNTIMEOUT",
        "KICK",
        "SOFTBAN",
        "TEMPBAN",
        "BAN",
        "BANISH",
        "UNBANISH",
        "UNBAN",
        "VMUTE",
        "VUNMUTE",
        "DEAFEN",
        "UNDEAFEN",
        "DISCONNECT",
        "MOVE",
        "NICK",
        "POST_LOCK",
        "POST_UNLOCK",
        "POST_ARCHIVE",
        "POST_REOPEN",
        "POST_CLOSE",
        "POST_DELETE",
        "POST_PIN",
        "POST_UNPIN",
        "POST_TAG",
        "POST_SLOWMODE",
        "POST_APPROVE",
        "POST_REJECT",
        "POST_SOLVED",
        "POST_DUPLICATE_KEEP",
        "POST_DUPLICATE_DELETE",
        "POST_DUPLICATE_DELETE_AUTO",
        "POST_APPEAL",
      ],
    },
  },
  {
    versionKey: false,
    autoIndex: false,
    timestamps: {
      createdAt: "created_at",
      updatedAt: false,
    },
  }
);

const Model = mongoose.model("mod-logs", Schema);

module.exports = {
  model: Model,

  addModLogToDb: async (admin, target, reason, type) =>
    await new Model({
      guild_id: admin.guild.id,
      member_id: target?.id,
      reason,
      admin: {
        id: admin.id,
        tag: admin.user.tag,
      },
      type,
    }).save(),

  getWarningLogs: async (guildId, targetId) =>
    Model.find({
      guild_id: guildId,
      member_id: targetId,
      type: "WARN",
    })
      .sort({ created_at: 1 })
      .lean(),

  removeWarningLog: async (guildId, targetId, warningId) =>
    Model.deleteOne({
      _id: warningId,
      guild_id: guildId,
      member_id: targetId,
      type: "WARN",
    }),

  clearWarningLogs: async (guildId, targetId) =>
    Model.deleteMany({
      guild_id: guildId,
      member_id: targetId,
      type: "WARN",
    }),
};
