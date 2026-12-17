const mongoose = require("mongoose");

const Schema = new mongoose.Schema(
  {
    _id: String,
    status: { type: String, enum: ["online", "idle", "dnd", "invisible"], default: "dnd" },
    type: {
      type: String,
      enum: ["CUSTOM", "PLAYING", "WATCHING", "LISTENING", "COMPETING"],
      default: "CUSTOM",
    },
    messages: { type: [String], default: [] },
    updated_by: String,
  },
  {
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  }
);

const Model = mongoose.model("bot-config", Schema);

const KEY = "presence";

let cache = null;
let cacheAt = 0;
const CACHE_TTL = 30 * 1000;

module.exports = {
  model: Model,

  /**
   * Get the persisted bot presence override (or null when not configured)
   */
  getPresenceConfig: async ({ fresh = false } = {}) => {
    if (!fresh && cache !== null && Date.now() - cacheAt < CACHE_TTL) return cache;
    const doc = await Model.findById(KEY).lean().catch(() => null);
    cache = doc || null;
    cacheAt = Date.now();
    return cache;
  },

  /**
   * Persist a partial presence override
   * @param {object} patch
   */
  savePresenceConfig: async (patch = {}) => {
    const update = {};
    if (patch.status) update.status = patch.status;
    if (patch.type) update.type = patch.type;
    if (Array.isArray(patch.messages)) update.messages = patch.messages;
    if (patch.updated_by) update.updated_by = patch.updated_by;

    const doc = await Model.findOneAndUpdate({ _id: KEY }, { $set: update }, { upsert: true, new: true }).lean();
    cache = doc;
    cacheAt = Date.now();
    return doc;
  },

  /**
   * Remove the override so the config.js presence is used again
   */
  resetPresenceConfig: async () => {
    await Model.deleteOne({ _id: KEY });
    cache = null;
    cacheAt = 0;
  },
};
