const { ActionRowBuilder, StringSelectMenuBuilder, AttachmentBuilder, MessageFlags } = require("discord.js");
const FixedSizeMap = require("fixedsize-map");
const { renderSource } = require("@helpers/quote/renderer");
const { updateArchivedQuote } = require("@helpers/quote/archive");
const { DEFAULTS } = require("@helpers/quote/options");
const { getUser } = require("@schemas/User");
const { error } = require("@helpers/Logger");

const MENU_ID = "QUOTE_SETTINGS";
const SESSION_TTL = 10 * 60 * 1000; // auto-save after 10 minutes of inactivity
const RENDER_DEBOUNCE = 600;

const MENU_OPTIONS = [
  { label: "Toggle quote marks", emoji: "💬", value: "marks" },
  { label: "Toggle bold", emoji: "🅱️", value: "bold" },
  { label: "Toggle italic", emoji: "🖋️", value: "italic" },
  { label: "Cycle avatar style", emoji: "🖼️", value: "avatar" },
  { label: "Cycle image ratio", emoji: "📐", value: "ratio" },
  { label: "Save as my defaults", emoji: "💾", value: "save" },
  { label: "Reset to defaults", emoji: "♻️", value: "reset" },
];

const sessions = new FixedSizeMap(500);
const expiryTimers = new Map();
const renderTimers = new Map();

/**
 * Build the quote settings select menu
 */
function buildComponents() {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(MENU_ID)
    .setPlaceholder("Adjust quote settings...")
    .addOptions(MENU_OPTIONS);

  return [new ActionRowBuilder().addComponents(menu)];
}

/**
 * Apply a toggle option to the preference object
 * @param {object} prefs
 * @param {string} option
 */
function applyToggle(prefs, option) {
  if (option === "marks") prefs.marks = !prefs.marks;
  else if (option === "bold") prefs.bold = !prefs.bold;
  else if (option === "italic") prefs.italic = !prefs.italic;
  else if (option === "avatar") {
    const cycle = ["faded", "color", "grayscale"];
    prefs.avatar = cycle[(cycle.indexOf(prefs.avatar) + 1) % cycle.length];
  } else if (option === "ratio") {
    prefs.ratio = prefs.ratio === "wide" ? "square" : "wide";
  }
}

module.exports = {
  MENU_ID,
  buildComponents,

  /**
   * Register a freshly sent quote for live setting changes
   * @param {import('@src/structures').BotClient} client
   * @param {import('discord.js').Message} message
   * @param {{prefs: object, owner: import('discord.js').User, source: object}} session
   */
  async register(client, message, session) {
    if (!client || !message || !session?.owner) return;

    sessions.add(message.id, {
      prefs: { ...DEFAULTS, ...session.prefs },
      ownerId: session.owner.id,
      owner: {
        id: session.owner.id,
        username: session.owner.username,
        discriminator: session.owner.discriminator,
      },
      source: session.source,
      archive: session.archive || null,
      message,
      client,
    });
    resetExpiry(message.id);
  },

  /**
   * Handle a quote settings select menu interaction
   * @param {import('discord.js').StringSelectMenuInteraction} interaction
   */
  async handleSelect(interaction) {
    const session = sessions.get(interaction.message.id);
    if (!session || interaction.user.id !== session.ownerId) {
      return interaction
        .reply({
          content: "`SYSTEM 128 // QUOTE` — this quote session is closed or owned by someone else.",
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }

    const option = interaction.values?.[0];
    await interaction.deferUpdate().catch(() => {});

    if (option === "save") {
      return finalize(session, interaction.message.id, true);
    }

    if (option === "reset") {
      session.prefs = { ...DEFAULTS };
      await persist(session).catch((ex) => error("quoteReset", ex));
      scheduleRender(interaction.message.id);
      resetExpiry(interaction.message.id);
      return;
    }

    if (!["marks", "bold", "italic", "avatar", "ratio"].includes(option)) return;

    applyToggle(session.prefs, option);
    scheduleRender(interaction.message.id);
    resetExpiry(interaction.message.id);
  },
};

/**
 * @param {string} messageId
 */
function resetExpiry(messageId) {
  const session = sessions.get(messageId);
  if (!session) return;

  const existing = expiryTimers.get(messageId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    expiryTimers.delete(messageId);
    const current = sessions.get(messageId);
    if (!current) return;
    finalize(current, messageId, true).catch((ex) => error("quoteAutosave", ex));
  }, SESSION_TTL);

  if (typeof timer.unref === "function") timer.unref();
  expiryTimers.set(messageId, timer);
}

/**
 * Coalesce rapid changes into a single image edit
 * @param {string} messageId
 */
function scheduleRender(messageId) {
  const existing = renderTimers.get(messageId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    renderTimers.delete(messageId);
    const session = sessions.get(messageId);
    if (!session) return;
    renderSession(session, messageId, false).catch((ex) => error("quoteRender", ex));
  }, RENDER_DEBOUNCE);

  if (typeof timer.unref === "function") timer.unref();
  renderTimers.set(messageId, timer);
}

/**
 * Render the quote and edit the message
 * @param {object} session
 * @param {string} messageId
 * @param {boolean} closeMenu
 */
async function renderSession(session, messageId, closeMenu) {
  const buffer = await renderSource(session.source, session.prefs);
  const attachment = new AttachmentBuilder(buffer, { name: "quote.png" });

  try {
    await session.message.edit({
      files: [attachment],
      attachments: [],
      components: closeMenu ? [] : buildComponents(),
    });
    await updateArchivedQuote(session.client, session.archive, { buffer });
  } catch {
    if (!closeMenu) sessions.remove(messageId);
  }
}

/**
 * Save settings, remove the menu and end the session
 * @param {object} session
 * @param {string} messageId
 * @param {boolean} closeMenu
 */
async function finalize(session, messageId, closeMenu) {
  const pending = renderTimers.get(messageId);
  if (pending) {
    clearTimeout(pending);
    renderTimers.delete(messageId);
  }
  const expiry = expiryTimers.get(messageId);
  if (expiry) {
    clearTimeout(expiry);
    expiryTimers.delete(messageId);
  }

  sessions.remove(messageId);
  await persist(session).catch((ex) => error("quoteSave", ex));

  if (pending) {
    await renderSession(session, messageId, closeMenu).catch((ex) => error("quoteRender", ex));
  } else if (closeMenu) {
    await session.message.edit({ components: [] }).catch(() => {});
  }
}

/**
 * Save the current preferences as the user's defaults
 * @param {object} session
 */
async function persist(session) {
  const userDb = await getUser(session.owner);
  for (const [key, value] of Object.entries(session.prefs)) {
    userDb.set(`quote.${key}`, value);
  }
  await userDb.save();
}
