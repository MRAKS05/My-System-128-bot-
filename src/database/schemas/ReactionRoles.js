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
    for (const doc of docs) {
      const guild = client.guilds.cache.get(doc.guild_id);
      if (!guild) continue;
      if (!guild.channels.cache.has(doc.channel_id)) continue;
      setCaches(doc);
    }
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
