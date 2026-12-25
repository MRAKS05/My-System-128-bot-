const mongoose = require("mongoose");

const reqString = {
  type: String,
  required: true,
};

const Schema = new mongoose.Schema(
  {
    guild_id: reqString,
    channel_id: reqString,
    message_id: reqString,
    mode: { type: String, enum: ["REACTION", "BUTTON", "SELECT"], default: "REACTION" },
    behavior: { type: String, enum: ["TOGGLE", "UNIQUE", "ADD", "REMOVE"], default: "TOGGLE" },
    title: String,
    description: String,
    color: String,
    roles: [
      {
        _id: false,
        emote: { type: String, default: "" },
        role_id: reqString,
        label: String,
        style: String,
        description: String,
      },
    ],
  },
  {
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  }
);

const Model = mongoose.model("reaction-roles", Schema);

// Cache
const rrCache = new Map();
const panelCache = new Map();
const getKey = (guildId, channelId, messageId) => `${guildId}|${channelId}|${messageId}`;

function toLean(doc) {
  return typeof doc?.toObject === "function" ? doc.toObject() : doc;
}

function setCaches(doc) {
  const panel = toLean(doc);
  if (!panel) return null;
  rrCache.set(getKey(panel.guild_id, panel.channel_id, panel.message_id), panel.roles || []);
  panelCache.set(panel.message_id, panel);
  return panel;
}

function clearCaches(doc) {
  if (!doc) return;
  rrCache.delete(getKey(doc.guild_id, doc.channel_id, doc.message_id));
  panelCache.delete(doc.message_id);
}

module.exports = {
  model: Model,

  cacheReactionRoles: async (client) => {
    rrCache.clear();
    panelCache.clear();

    const docs = await Model.find().lean();
    const staleIds = [];
    const inspect = async (doc) => {
      const guild = client.guilds.cache.get(doc.guild_id);
      if (!guild) return { doc, stale: true, cache: false };
      const channel =
        guild.channels.cache.get(doc.channel_id) || (await guild.channels.fetch(doc.channel_id).catch(() => null));
      if (!channel?.isTextBased?.()) return { doc, stale: true, cache: false };
      let message = null;
      let fetchError = null;
      try {
        message = await channel.messages.fetch(doc.message_id);
      } catch (ex) {
        fetchError = ex;
      }
      if (!message) {
        const missing = !fetchError || fetchError.code === 10008 || fetchError.status === 404;
        return { doc, stale: missing, cache: !missing };
      }
      return { doc, stale: false, cache: true };
    };
    const batchSize = 8;
    for (let i = 0; i < docs.length; i += batchSize) {
      const results = await Promise.all(docs.slice(i, i + batchSize).map(inspect));
      for (const result of results) {
        if (result.stale) staleIds.push(result.doc._id);
        if (result.cache) setCaches(result.doc);
      }
    }
    if (staleIds.length > 0) await Model.deleteMany({ _id: { $in: staleIds } });
  },

  /** Legacy helper: returns only the roles array for a message */
  getReactionRoles: (guildId, channelId, messageId) => rrCache.get(getKey(guildId, channelId, messageId)) || [],

  getPanel: (guildId, channelId, messageId) => panelCache.get(messageId) || null,

  getPanelByMessage: async (messageId) => {
    if (panelCache.has(messageId)) return panelCache.get(messageId);
    const doc = await Model.findOne({ message_id: messageId }).lean();
    if (!doc) return null;
    return setCaches(doc);
  },

  listPanels: async (guildId) => Model.find({ guild_id: guildId }).lean(),

  createPanel: async ({ guildId, channelId, messageId, mode = "REACTION", behavior = "TOGGLE", title, description, color }) => {
    const doc = await Model.findOneAndUpdate(
      { message_id: messageId },
      {
        guild_id: guildId,
        channel_id: channelId,
        message_id: messageId,
        mode,
        behavior,
        title,
        description,
        color,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    return setCaches(doc);
  },

  updatePanel: async (messageId, patch = {}) => {
    const update = {};
    for (const key of ["mode", "behavior", "title", "description", "color"]) {
      if (patch[key] !== undefined) update[key] = patch[key];
    }
    if (patch.roles !== undefined) {
      update.roles = (Array.isArray(patch.roles) ? patch.roles : []).map((entry) => ({
        emote: entry.emote || "",
        role_id: entry.role_id,
        label: entry.label || undefined,
        style: entry.style || undefined,
        description: entry.description || undefined,
      }));
    }
    if (Object.keys(update).length === 0) return panelCache.get(messageId) || null;
    const doc = await Model.findOneAndUpdate({ message_id: messageId }, { $set: update }, { new: true }).lean();
    return doc ? setCaches(doc) : null;
  },

  setPanelRoles: async (messageId, roles = []) => {
    const normalized = (Array.isArray(roles) ? roles : []).map((entry) => ({
      emote: entry.emote || "",
      role_id: entry.role_id,
      label: entry.label || undefined,
      style: entry.style || undefined,
      description: entry.description || undefined,
    }));
    const doc = await Model.findOneAndUpdate({ message_id: messageId }, { $set: { roles: normalized } }, { new: true }).lean();
    return doc ? setCaches(doc) : null;
  },

  addPanelRole: async (messageId, entry) => {
    const { emote = "", role_id, label, style, description } = entry;

    // replace an existing entry with the same role or emote
    const filter = { message_id: messageId };
    await Model.updateOne(filter, { $pull: { roles: { role_id } } });
    if (emote) await Model.updateOne(filter, { $pull: { roles: { emote } } });

    const doc = await Model.findOneAndUpdate(
      filter,
      { $push: { roles: { emote, role_id, label, style, description } } },
      { new: true }
    ).lean();
    return doc ? setCaches(doc) : null;
  },

  removePanelRole: async (messageId, { roleId, emote }) => {
    const filter = { message_id: messageId };
    let doc = null;
    if (roleId) doc = await Model.findOneAndUpdate(filter, { $pull: { roles: { role_id: roleId } } }, { new: true }).lean();
    if (emote && !roleId) doc = await Model.findOneAndUpdate(filter, { $pull: { roles: { emote } } }, { new: true }).lean();
    if (!roleId && !emote) doc = await Model.findOneAndUpdate(filter, { $set: { roles: [] } }, { new: true }).lean();
    return doc ? setCaches(doc) : null;
  },

  deletePanel: async (messageId) => {
    const doc = await Model.findOneAndDelete({ message_id: messageId }).lean();
    if (doc) clearCaches(doc);
    return doc;
  },

  deletePanelsByMessageIds: async (messageIds) => {
    const ids = (Array.isArray(messageIds) ? messageIds : [messageIds]).filter(Boolean);
    if (ids.length === 0) return 0;
    const docs = await Model.find({ message_id: { $in: ids } }).lean();
    for (const doc of docs) clearCaches(doc);
    const result = await Model.deleteMany({ message_id: { $in: ids } });
    return result.deletedCount || 0;
  },

  /** Legacy helpers kept for existing commands */
  addReactionRole: async (guildId, channelId, messageId, emote, roleId) => {
    const filter = { guild_id: guildId, channel_id: channelId, message_id: messageId };
    await Model.updateOne(filter, { $pull: { roles: { emote } } });

    const data = await Model.findOneAndUpdate(
      filter,
      { $push: { roles: { emote, role_id: roleId } } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    setCaches(data);
  },

  removeReactionRole: async (guildId, channelId, messageId) => {
    const doc = await Model.findOneAndDelete({
      guild_id: guildId,
      channel_id: channelId,
      message_id: messageId,
    }).lean();
    if (doc) clearCaches(doc);
    else rrCache.delete(getKey(guildId, channelId, messageId));
  },
};
