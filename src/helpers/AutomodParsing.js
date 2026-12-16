/**
 * Split a comma/newline separated user input into unique trimmed entries
 * @param {string|string[]} raw
 * @returns {string[]}
 */
function splitCommaList(raw) {
  const source = Array.isArray(raw) ? raw.join(",") : String(raw || "");
  const seen = new Set();
  const entries = [];
  for (const part of source.split(/[,\n]/)) {
    const entry = part.trim();
    if (!entry) continue;
    const key = entry.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
  }
  return entries;
}

/**
 * Resolve comma separated role mentions, IDs or names
 * @param {import("discord.js").Guild} guild
 * @param {string|string[]} raw
 */
function resolveRoles(guild, raw) {
  const found = [];
  const missing = [];
  const seen = new Set();

  for (const query of splitCommaList(raw)) {
    const matches = guild.findMatchingRoles(query);
    if (!matches.length) {
      missing.push(query);
      continue;
    }
    const role = matches[0];
    if (seen.has(role.id)) continue;
    seen.add(role.id);
    found.push(role);
  }

  return { found, missing };
}

/**
 * Resolve comma separated channel mentions, IDs or names
 * @param {import("discord.js").Guild} guild
 * @param {string|string[]} raw
 * @param {import("discord.js").GuildChannelTypes[]} [types]
 */
function resolveChannels(guild, raw, types) {
  const found = [];
  const missing = [];
  const seen = new Set();

  for (const query of splitCommaList(raw)) {
    const matches = types ? guild.findMatchingChannels(query, types) : guild.findMatchingChannels(query);
    if (!matches.length) {
      missing.push(query);
      continue;
    }
    const channel = matches[0];
    if (seen.has(channel.id)) continue;
    seen.add(channel.id);
    found.push(channel);
  }

  return { found, missing };
}

/**
 * Normalize a domain input and return null when invalid
 * @param {string} entry
 */
function normalizeDomain(entry) {
  const cleaned = String(entry || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    .split("?")[0]
    .trim();

  if (!cleaned || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleaned)) return null;
  return cleaned;
}

module.exports = {
  splitCommaList,
  resolveRoles,
  resolveChannels,
  normalizeDomain,
};
