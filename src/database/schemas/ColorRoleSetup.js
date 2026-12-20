const mongoose = require("mongoose");

const Schema = new mongoose.Schema({
  guild_id: { type: String, required: true, unique: true },
  channel_id: String,
  panel_message_id: String,
  layout: { type: String, enum: ["SELECT", "BUTTON", "REACTION"], default: "SELECT" },
  created_role_ids: { type: [String], default: [] },
  reused_role_ids: { type: [String], default: [] },
  custom_palette: [
    {
      _id: false,
      name: String,
      color: String,
      emoji: String,
    },
  ],
  excluded_palette: { type: [String], default: [] },
  created_at: { type: Date, default: Date.now },
  updated_at: { type: Date, default: Date.now },
});

const Model = mongoose.model("color-role-setup", Schema);

module.exports = {
  model: Model,
  getSetup: (guildId) => Model.findOne({ guild_id: guildId }).lean(),
  saveSetup: (guildId, patch = {}) =>
    Model.findOneAndUpdate(
      { guild_id: guildId },
      { $set: { ...patch, updated_at: new Date() }, $setOnInsert: { created_at: new Date() } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean(),
  deleteSetup: (guildId) => Model.findOneAndDelete({ guild_id: guildId }).lean(),
};
