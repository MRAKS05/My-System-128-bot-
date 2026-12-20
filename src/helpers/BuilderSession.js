const crypto = require("crypto");
const { MessageFlags } = require("discord.js");
const { buildV2Payload } = require("@helpers/Cards");

const SESSION_TTL_MS = 15 * 60 * 1000;
const sessions = new Map();

function sweepExpired() {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.updatedAt > SESSION_TTL_MS) sessions.delete(id);
  }
}

function makeId() {
  for (let i = 0; i < 10; i += 1) {
    const id = crypto.randomBytes(4).toString("hex");
    if (!sessions.has(id)) return id;
  }
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`.slice(-8);
}

/**
 * Create a short-lived builder session
 * @param {object} options
 * @param {string} options.type
 * @param {string} options.guildId
 * @param {string} options.userId
 * @param {object} [options.data]
 */
function createSession({ type, guildId, userId, data = {} }) {
  sweepExpired();
  const now = Date.now();
  const session = {
    id: makeId(),
    type,
    guildId,
    userId,
    data,
    createdAt: now,
    updatedAt: now,
  };
  sessions.set(session.id, session);
  return session;
}

/**
 * @param {string} id
 */
function getSession(id) {
  sweepExpired();
  return sessions.get(id) || null;
}

/**
 * @param {object} session
 */
function touchSession(session) {
  if (session) session.updatedAt = Date.now();
}

/**
 * @param {string} id
 */
function deleteSession(id) {
  sessions.delete(id);
}

/**
 * Validate ownership and guild of a session
 * @param {import("discord.js").BaseInteraction} interaction
 * @param {string} id
 * @param {string} [type]
 */
function getOwnedSession(interaction, id, type) {
  const session = getSession(id);
  if (!session || (type && session.type !== type)) {
    return { session: null, error: "This editor has expired or no longer exists. Open it again." };
  }
  const userId = interaction.user?.id;
  if (session.guildId !== interaction.guildId || session.userId !== userId) {
    return { session: null, error: "This editor belongs to someone else." };
  }
  if (session.type === "rpb" && session.guildId !== interaction.guildId) {
    return { session: null, error: "This editor is not valid in this server." };
  }
  touchSession(session);
  return { session, error: null };
}

/**
 * Send an ephemeral text reply or follow-up
 * @param {import("discord.js").BaseInteraction} interaction
 * @param {string} content
 */
async function respondEphemeral(interaction, content) {
  const payload = { content, flags: MessageFlags.Ephemeral };
  try {
    if (interaction.deferred || interaction.replied) return await interaction.followUp(payload);
    return await interaction.reply(payload);
  } catch {
    return null;
  }
}

/**
 * Render/update the ephemeral editor card
 * @param {import("discord.js").BaseInteraction} interaction
 * @param {Array} components
 * @param {object} [options]
 * @param {boolean} [options.ephemeral]
 */
async function updateEditor(interaction, components, { ephemeral = false } = {}) {
  const payload = buildV2Payload(components, { ephemeral });
  if (interaction.isChatInputCommand()) {
    if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
    return interaction.reply(payload);
  }
  if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
    if (interaction.isModalSubmit() && !interaction.isFromMessage()) {
      if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
      return interaction.reply(payload);
    }
    if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
    return interaction.update(payload);
  }
  if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
  return interaction.reply(payload);
}

/**
 * Remove the editor message
 * @param {import("discord.js").BaseInteraction} interaction
 */
async function deleteEditor(interaction) {
  try {
    if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
    await interaction.deleteReply();
    return true;
  } catch {
    try {
      if (interaction.message) await interaction.message.delete();
      return true;
    } catch {
      return false;
    }
  }
}

module.exports = {
  SESSION_TTL_MS,
  createSession,
  getSession,
  touchSession,
  deleteSession,
  getOwnedSession,
  respondEphemeral,
  updateEditor,
  deleteEditor,
};
