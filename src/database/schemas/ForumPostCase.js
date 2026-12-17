const mongoose = require("mongoose");

const Schema = new mongoose.Schema(
  {
    guild_id: { type: String, required: true, index: true },
    channel_id: { type: String, required: true },
    thread_id: { type: String, required: true, index: true },
    owner_id: { type: String, default: "" },
    case_type: { type: String, enum: ["duplicate", "rejection"], default: "duplicate", index: true },
    reason: { type: String, default: "" },
    appealable: { type: Boolean, default: true },
    duplicate_thread_id: { type: String, default: "" },
    warning_message_id: { type: String, default: "" },
    status: { type: String, enum: ["pending", "kept", "deleted"], default: "pending", index: true },
    due_at: { type: Date, required: true, index: true },
    grace_minutes: { type: Number, default: 60 },
    appeal: { type: String, default: "" },
    appealed_at: Date,
    reminded_at: Date,
    resolved_by: String,
    resolved_at: Date,
  },
  {
    versionKey: false,
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

const Model = mongoose.model("forum-post-cases", Schema);

module.exports = Model;
