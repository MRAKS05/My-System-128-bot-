const { AttachmentBuilder } = require("discord.js");
const FixedSizeMap = require("fixedsize-map");
const { renderSource } = require("@helpers/quote/renderer");
const { DEFAULTS } = require("@helpers/quote/options");
const { getUser } = require("@schemas/User");
const { error } = require("@helpers/Logger");

const SESSION_TTL = 5 * 60 * 1000;
const RENDER_DEBOUNCE = 700;

const REACTIONS = ["🌗", "💬", "🅱️", "🖋️", "🖼️", "📐", "👤", "💾", "♻️"];

const TOGGLES = {
  "🌗": (prefs) => {
    prefs.theme = prefs.theme === "dark" ? "light" : "dark";
  },
  "💬": (prefs) => {
    prefs.marks = !prefs.marks;
  },
  "🅱": (prefs) => {
    prefs.bold = !prefs.bold;
  },
  "🖋": (prefs) => {
    prefs.italic = !prefs.italic;
  },
  "🖼": (prefs) => {
    const cycle = ["faded", "color", "grayscale"];
    prefs.avatar = cycle[(cycle.indexOf(prefs.avatar) + 1) % cycle.length];
  },
  "📐": (prefs) => {
    prefs.ratio = prefs.ratio === "wide" ? "square" : "wide";
  },
  "👤": (prefs) => {
    prefs.author = !prefs.author;
  },
};

const sessions = new FixedSizeMap(500);
const expiryTimers = new Map();
const renderTimers = new Map();

module.exports = {
  /**
   * Register a freshly sent quote for live reaction toggles
   * @param {import('@src/structures').BotClient} client
   * @param {import('discord.js').Message} message
   * @param {{prefs: object, ownerId: string, source: object}} session
   */
  async register(client, message, session) {
    if (!client || !message || !session) return;

    sessions.add(message.id, {
      prefs: { ...DEFAULTS, ...session.prefs },
      ownerId: session.ownerId,
      source: session.source,
      message,
      client,
      expiresAt: Date.now() + SESSION_TTL,
    });
    resetExpiry(message.id);

    for (const emoji of REACTIONS) {
      await message.react(emoji).catch(() => {});
    }
  },

  /**
   * @param {import('discord.js').MessageReaction} reaction
   * @param {import('discord.js').User} user
   */
  async handleReactionAdd(reaction, user) {
    const session = sessions.get(reaction.message.id);
    if (!session) return;
    if (user.id !== session.ownerId) return;

    const name = (reaction.emoji.name || "").replace(/\uFE0F/g, "");
    const toggle = TOGGLES[name];

    if (!toggle && name !== "💾" && name !== "♻") return;

    await reaction.users.remove(user.id).catch(() => {});

    if (toggle) {
      toggle(session.prefs);
      scheduleRender(reaction.message.id);
    } else if (name === "💾") {
      await persist(session, user).catch((ex) => error("quoteSave", ex));
    } else {
      session.prefs = { ...DEFAULTS };
      await persist(session, user).catch((ex) => error("quoteReset", ex));
      scheduleRender(reaction.message.id);
    }

    resetExpiry(reaction.message.id);
  },
};

/**
 * @param {string} messageId
 */
function resetExpiry(messageId) {
  const session = sessions.get(messageId);
  if (!session) return;

  session.expiresAt = Date.now() + SESSION_TTL;

  const existing = expiryTimers.get(messageId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    sessions.remove(messageId);
    expiryTimers.delete(messageId);
    const pending = renderTimers.get(messageId);
    if (pending) clearTimeout(pending);
    renderTimers.delete(messageId);
  }, SESSION_TTL);

  if (typeof timer.unref === "function") timer.unref();
  expiryTimers.set(messageId, timer);
}

/**
 * Coalesce rapid toggles into a single re-render
 * @param {string} messageId
 */
function scheduleRender(messageId) {
  const existing = renderTimers.get(messageId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    renderTimers.delete(messageId);
    render(messageId).catch((ex) => error("quoteRender", ex));
  }, RENDER_DEBOUNCE);

  if (typeof timer.unref === "function") timer.unref();
  renderTimers.set(messageId, timer);
}

/**
 * @param {string} messageId
 */
async function render(messageId) {
  const session = sessions.get(messageId);
  if (!session) return;

  const buffer = await renderSource(session.source, session.prefs);
  const attachment = new AttachmentBuilder(buffer, { name: "quote.png" });

  try {
    await session.message.edit({ files: [attachment], attachments: [] });
  } catch {
    sessions.remove(messageId);
  }
}

/**
 * Save the current preferences as the user's defaults
 * @param {object} session
 * @param {import('discord.js').User} user
 */
async function persist(session, user) {
  const userDb = await getUser(user);
  for (const [key, value] of Object.entries(session.prefs)) {
    userDb.set(`quote.${key}`, value);
  }
  await userDb.save();
}
