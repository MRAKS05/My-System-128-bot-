const mongoose = require("mongoose");

const buttonSchema = new mongoose.Schema(
  {
    _id: false,
    label: String,
    url: String,
    emoji: mongoose.Schema.Types.Mixed,
    style: String,
  },
  { _id: false }
);

const roleSchema = new mongoose.Schema(
  {
    _id: false,
    role_id: { type: String, required: true },
    label: String,
    emote: String,
    style: String,
    description: String,
  },
  { _id: false }
);

const Schema = new mongoose.Schema(
  {
    guild_id: { type: String, required: true, index: true },
    channel_id: { type: String, required: true },
    message_id: { type: String, required: true, unique: true },
    accent: String,
    heading: String,
    body: String,
    footer: String,
    images: { type: [String], default: [] },
    buttons: { type: [buttonSchema], default: [] },
    roles: { type: [roleSchema], default: [] },
    role_layout: { type: String, enum: ["BUTTON", "SELECT", "REACTION"], default: "BUTTON" },
    role_behavior: { type: String, enum: ["TOGGLE", "UNIQUE", "ADD", "REMOVE"], default: "TOGGLE" },
  },
  {
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  }
);

const Model = mongoose.model("embed-messages", Schema);

function normalizeButtons(buttons) {
  return (Array.isArray(buttons) ? buttons : []).slice(0, 5).map((item) => ({
    label: String(item?.label || "Open").slice(0, 80),
    url: String(item?.url || ""),
    emoji: item?.emoji ?? null,
    style: String(item?.style || "").slice(0, 20),
  }));
}

function normalizeRoles(roles) {
  return (Array.isArray(roles) ? roles : []).slice(0, 25).map((entry) => ({
    role_id: String(entry?.role_id || ""),
    label: String(entry?.label || "").slice(0, 80),
    emote: String(entry?.emote || "").slice(0, 100),
    style: String(entry?.style || "").slice(0, 20),
    description: String(entry?.description || "").slice(0, 100),
  }));
}

function recordFields(data) {
  return {
    accent: String(data.accent || ""),
    heading: String(data.heading || "").slice(0, 256),
    body: String(data.body || "").slice(0, 4000),
    footer: String(data.footer || "").slice(0, 1024),
    images: (Array.isArray(data.images) ? data.images : []).slice(0, 10).map(String),
    buttons: normalizeButtons(data.buttons),
    roles: normalizeRoles(data.roles),
    role_layout: data.roleLayout || "BUTTON",
    role_behavior: data.roleBehavior || "TOGGLE",
  };
}

module.exports = {
  model: Model,

  getEmbedRecord: (messageId) => Model.findOne({ message_id: messageId }).lean(),

  listEmbedRecords: (guildId) => Model.find({ guild_id: guildId }).sort({ updated_at: -1 }).lean(),

  saveEmbedRecord: async ({ guildId, channelId, messageId, data }) => {
    const doc = await Model.findOneAndUpdate(
      { message_id: messageId },
      {
        $set: {
          guild_id: guildId,
          channel_id: channelId,
          message_id: messageId,
          ...recordFields(data),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    return doc;
  },

  updateEmbedRecord: async (messageId, data) => {
    const doc = await Model.findOneAndUpdate(
      { message_id: messageId },
      { $set: recordFields(data) },
      { new: true }
    ).lean();
    return doc;
  },

  deleteEmbedRecord: (messageId) => Model.findOneAndDelete({ message_id: messageId }).lean(),

  deleteEmbedRecordsByMessageIds: async (messageIds) => {
    const ids = (Array.isArray(messageIds) ? messageIds : [messageIds]).filter(Boolean);
    if (ids.length === 0) return 0;
    const result = await Model.deleteMany({ message_id: { $in: ids } });
    return result.deletedCount || 0;
  },

  reconcileEmbedRecords: async (client) => {
    const docs = await Model.find().lean();
    const staleIds = [];
    const inspect = async (doc) => {
      const guild = client.guilds.cache.get(doc.guild_id);
      if (!guild) return { doc, stale: true };
      const channel =
        guild.channels.cache.get(doc.channel_id) || (await guild.channels.fetch(doc.channel_id).catch(() => null));
      if (!channel?.isTextBased?.()) return { doc, stale: true };
      let message = null;
      let fetchError = null;
      try {
        message = await channel.messages.fetch(doc.message_id);
      } catch (ex) {
        fetchError = ex;
      }
      const missing = !message && (!fetchError || fetchError.code === 10008 || fetchError.status === 404);
      return { doc, stale: missing };
    };
    const batchSize = 8;
    for (let i = 0; i < docs.length; i += batchSize) {
      const results = await Promise.all(docs.slice(i, i + batchSize).map(inspect));
      for (const result of results) {
        if (result.stale) staleIds.push(result.doc._id);
      }
    }
    if (staleIds.length > 0) await Model.deleteMany({ _id: { $in: staleIds } });
    return staleIds.length;
  },
};
