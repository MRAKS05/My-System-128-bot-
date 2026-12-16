const mongoose = require("mongoose");

const reqString = {
  type: String,
  required: true,
};

const Schema = new mongoose.Schema(
  {
    guild_id: reqString,
    member_id: reqString,
    content: String,
    reason: String,
    strikes: Number,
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

const Model = mongoose.model("automod-logs", Schema);

module.exports = {
  addAutoModLogToDb: async (member, content, reason, strikes) => {
    if (!member) throw new Error("Member is undefined");
    await new Model({
      guild_id: member.guild.id,
      member_id: member.id,
      content,
      reason,
      strikes,
    }).save();
  },

  getAutoModLogs: async (guildId, memberId) =>
    Model.find({
      guild_id: guildId,
      member_id: memberId,
    })
      .sort({ created_at: 1 })
      .lean(),

  clearAutoModLogs: async (guildId, memberId) =>
    Model.deleteMany({
      guild_id: guildId,
      member_id: memberId,
    }),
};
