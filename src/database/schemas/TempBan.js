const mongoose = require("mongoose");

const Schema = new mongoose.Schema(
  {
    guild_id: { type: String, required: true },
    user_id: { type: String, required: true },
    mod_id: String,
    reason: String,
    expires_at: { type: Date, required: true, index: true },
  },
  {
    versionKey: false,
    timestamps: {
      createdAt: "created_at",
      updatedAt: false,
    },
  }
);

Schema.index({ guild_id: 1, user_id: 1 }, { unique: true });

const Model = mongoose.model("temp-bans", Schema);

module.exports = {
  model: Model,

  addTempBan: async (guildId, userId, modId, reason, expiresAt) =>
    Model.findOneAndUpdate(
      { guild_id: guildId, user_id: userId },
      { guild_id: guildId, user_id: userId, mod_id: modId, reason, expires_at: expiresAt },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ),

  getExpired: async () => Model.find({ expires_at: { $lte: new Date() } }).lean(),

  removeTempBan: async (guildId, userId) => Model.deleteOne({ guild_id: guildId, user_id: userId }),
};
