const DEFAULTS = Object.freeze({
  theme: "dark",
  marks: false,
  bold: false,
  italic: true,
  font: "serif",
  avatar: "faded",
  author: true,
  ratio: "wide",
});

const PRESETS = {
  classic: { ...DEFAULTS },
  paper: { ...DEFAULTS, theme: "light", marks: true, italic: false },
  terminal: { ...DEFAULTS, theme: "dark", font: "sans", bold: true, marks: true },
};

const VALUES = {
  theme: ["dark", "light"],
  font: ["serif", "sans"],
  avatar: ["faded", "color", "grayscale"],
  ratio: ["wide", "square"],
};

const BOOLEANS = ["marks", "bold", "italic", "author"];

/**
 * Clamp a preference object to known values
 * @param {object} input
 */
function sanitize(input = {}) {
  const prefs = { ...DEFAULTS };

  for (const [key, allowed] of Object.entries(VALUES)) {
    if (allowed.includes(input[key])) prefs[key] = input[key];
  }
  for (const key of BOOLEANS) {
    if (typeof input[key] === "boolean") prefs[key] = input[key];
  }

  return prefs;
}

/**
 * Parse "theme:light bold:on preset:paper" into preference overrides
 * @param {string} input
 */
function parseOptions(input) {
  const overrides = {};
  if (!input || typeof input !== "string") return overrides;

  for (const token of input.trim().split(/\s+/)) {
    if (!token) continue;
    const [rawKey, rawValue] = token.split(":");
    if (!rawKey || rawValue === undefined) continue;

    const key = rawKey.toLowerCase();
    const value = rawValue.toLowerCase();

    if (key === "preset") {
      if (PRESETS[value]) Object.assign(overrides, PRESETS[value]);
      continue;
    }

    if (VALUES[key]?.includes(value)) {
      overrides[key] = value;
      continue;
    }

    if (BOOLEANS.includes(key)) {
      if (["on", "true", "yes", "1"].includes(value)) overrides[key] = true;
      if (["off", "false", "no", "0"].includes(value)) overrides[key] = false;
    }
  }

  return overrides;
}

module.exports = {
  DEFAULTS,
  PRESETS,
  VALUES,
  BOOLEANS,
  sanitize,
  parseOptions,
};
