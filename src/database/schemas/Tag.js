const mongoose = require("mongoose");

const Schema = new mongoose.Schema(
  {
    guild_id: { type: String, required: true },
    name: { type: String, required: true },
    content: { type: String, required: true },
    author_id: String,
    uses: { type: Number, default: 0 },
  },
  {
    versionKey: false,
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  }
);

Schema.index({ guild_id: 1, name: 1 }, { unique: true });

const Model = mongoose.model("tags", Schema);

module.exports = {
  model: Model,

  getTag: async (guildId, name) => {
    if (!name) return null;
    return Model.findOne({ guild_id: guildId, name: name.toLowerCase() });
  },

  listTags: async (guildId) => Model.find({ guild_id: guildId }).sort({ name: 1 }).lean(),

  setTag: async (guildId, name, content, authorId) =>
    Model.findOneAndUpdate(
      { guild_id: guildId, name: name.toLowerCase() },
      { guild_id: guildId, name: name.toLowerCase(), content, author_id: authorId },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ),

  deleteTag: async (guildId, name) => Model.deleteOne({ guild_id: guildId, name: name.toLowerCase() }),

  useTag: async (guildId, name) => Model.updateOne({ guild_id: guildId, name: name.toLowerCase() }, { $inc: { uses: 1 } }),
};
