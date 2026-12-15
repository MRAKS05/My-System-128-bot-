const { getUser } = require("@schemas/User");
const { PRESETS, sanitize, parseOptions } = require("./options");

/**
 * Merge stored user defaults with preset and explicit overrides
 * @param {import('discord.js').User} author
 * @param {string|null} preset
 * @param {string} [settings]
 */
async function resolvePrefs(author, preset, settings) {
  let stored = {};
  try {
    const userDb = await getUser(author);
    stored = userDb.quote?.toObject ? userDb.quote.toObject() : userDb.quote || {};
  } catch {
    stored = {};
  }

  const base = sanitize(stored);
  const presetPrefs = preset && PRESETS[preset] ? PRESETS[preset] : {};
  return sanitize({ ...base, ...presetPrefs, ...parseOptions(settings) });
}

module.exports = {
  resolvePrefs,
};
