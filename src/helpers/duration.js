const UNIT_MS = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
};

const MAX_DURATION = 365 * 24 * 60 * 60 * 1000;

const DURATION_RE = /(\d+)\s*(w|d|h|m|s)/gi;

/**
 * Parse a human duration such as "1h30m", "7d" or "45s".
 * A bare number is treated as minutes. Returns milliseconds or null.
 * @param {string} input
 */
function parseDuration(input) {
  if (typeof input !== "string") return null;
  const text = input.trim().toLowerCase();
  if (!text) return null;

  if (/^\d+$/.test(text)) {
    const minutes = Number.parseInt(text, 10);
    return minutes > 0 ? Math.min(minutes * UNIT_MS.m, MAX_DURATION) : null;
  }

  const matches = [...text.matchAll(DURATION_RE)];
  if (!matches.length) return null;
  if (text.replace(DURATION_RE, "").trim()) return null;

  let ms = 0;
  for (const [, amount, unit] of matches) {
    ms += Number.parseInt(amount, 10) * UNIT_MS[unit.toLowerCase()];
  }

  if (ms <= 0) return null;
  return Math.min(ms, MAX_DURATION);
}

/**
 * Format milliseconds as "1w 2d 3h 4m 5s" (largest units first)
 * @param {number} ms
 */
function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";

  let remaining = Math.floor(ms / 1000);
  const parts = [];
  for (const [unit, size] of [
    ["w", 604800],
    ["d", 86400],
    ["h", 3600],
    ["m", 60],
    ["s", 1],
  ]) {
    if (remaining >= size) {
      parts.push(`${Math.floor(remaining / size)}${unit}`);
      remaining %= size;
    }
  }

  return parts.join(" ") || "0s";
}

module.exports = {
  parseDuration,
  formatDuration,
  MAX_DURATION,
};
