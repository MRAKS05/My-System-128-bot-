const mongoose = require("mongoose");

const Schema = new mongoose.Schema({
  _id: String,
  guild_id: { type: String, required: true, index: true },
  hub_id: String,
  owner_id: String,
  panel_message_id: String,
  name: String,
  locked: { type: Boolean, default: false },
  hidden: { type: Boolean, default: false },
  limit: { type: Number, default: 0 },
  bitrate: { type: Number, default: 64000 },
  region: { type: String, default: "auto" },
  trusted_users: { type: [String], default: [] },
  blocked_users: { type: [String], default: [] },
  created_at: { type: Date, default: Date.now },
  owner_absent_at: Date,
});

module.exports = mongoose.model("tempvoice", Schema);
