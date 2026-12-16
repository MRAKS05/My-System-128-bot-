const REFRESH_INTERVAL = 6 * 60 * 60 * 1000;
const FAILURE_RETRY = 5 * 60 * 1000;
const FETCH_TIMEOUT = 15 * 1000;

const SOURCES = {
  discord_scam: {
    label: "Discord AntiScam",
    url: "https://raw.githubusercontent.com/Discord-AntiScam/scam-links/main/list.json",
    parse: parseJsonArray,
  },
  yachts: {
    label: "Sinking Yachts",
    url: "https://phish.sinking.yachts/v2/all",
    parse: parseJsonArray,
  },
  openphish: {
    label: "OpenPhish",
    url: "https://openphish.com/feed.txt",
    parse: parseUrlFeed,
  },
  adult: {
    label: "StevenBlack adult blocklist",
    url: "https://raw.githubusercontent.com/StevenBlack/hosts/master/alternates/porn/hosts",
    parse: parseHostsFile,
  },
};

const SENSITIVITY_SOURCES = {
  low: ["discord_scam", "adult"],
  medium: ["discord_scam", "yachts", "adult"],
  high: ["discord_scam", "yachts", "openphish", "adult"],
};

const SOURCE_LABELS = {
  discord_scam: "Discord scam list",
  yachts: "Sinking Yachts phishing feed",
  openphish: "OpenPhish feed",
  adult: "adult content blocklist",
  shortener: "link shortener",
  suspicious_host: "suspicious host",
};

const URL_SHORTENERS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "is.gd",
  "v.gd",
  "ow.ly",
  "buff.ly",
  "rebrand.ly",
  "cutt.ly",
  "rb.gy",
  "shorturl.at",
  "tiny.cc",
  "adf.ly",
  "shorte.st",
  "bc.vc",
  "linktr.ee",
  "lnkd.in",
  "amzn.to",
  "youtu.be",
]);

const SUSPICIOUS_TLDS = new Set([
  "xyz",
  "top",
  "click",
  "loan",
  "work",
  "gq",
  "tk",
  "ml",
  "cf",
  "ga",
  "buzz",
  "rest",
  "cam",
  "zip",
  "mov",
  "country",
  "stream",
  "download",
  "racing",
  "win",
  "bid",
  "review",
  "party",
  "date",
  "quest",
  "cyou",
  "sbs",
  "lol",
]);

const sourceState = Object.fromEntries(
  Object.keys(SOURCES).map((name) => [
    name,
    { set: new Set(), loadedAt: 0, attemptedAt: 0, pending: null, lastError: null },
  ])
);

function normalizeDomain(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "")
    .replace(/[),.;!?]+$/g, "");
}

function parseJsonArray(text) {
  const data = JSON.parse(text);
  const set = new Set();
  if (!Array.isArray(data)) return set;
  for (const item of data) {
    if (typeof item !== "string") continue;
    const domain = normalizeDomain(item);
    if (domain && domain.includes(".")) set.add(domain);
  }
  return set;
}

function parseUrlFeed(text) {
  const set = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const value = line.trim();
    if (!value || value.startsWith("#")) continue;
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      if (host && host.includes(".")) set.add(host);
    } catch {
      const domain = normalizeDomain(value);
      if (domain && domain.includes(".")) set.add(domain);
    }
  }
  return set;
}

function parseHostsFile(text) {
  const set = new Set();
  const sinkholes = new Set(["0.0.0.0", "127.0.0.1", "::", "::1"]);
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2 || !sinkholes.has(parts[0])) continue;
    for (const entry of parts.slice(1)) {
      const domain = normalizeDomain(entry);
      if (domain && domain.includes(".")) set.add(domain);
    }
  }
  return set;
}

async function refreshSource(name) {
  const state = sourceState[name];
  const now = Date.now();
  if (state.set.size > 0 && now - state.loadedAt < REFRESH_INTERVAL) return;
  if (state.pending) return state.pending;
  if (state.lastError && now - state.attemptedAt < FAILURE_RETRY) return;

  state.attemptedAt = now;
  state.pending = (async () => {
    try {
      const res = await fetch(SOURCES[name].url, {
        headers: { "user-agent": "System128Bot/1.0" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const parsed = SOURCES[name].parse(text);
      if (!parsed.size) throw new Error("empty list");
      state.set = parsed;
      state.loadedAt = Date.now();
      state.lastError = null;
    } catch (ex) {
      state.lastError = ex?.message || String(ex);
      if (state.set.size > 0) state.loadedAt = Date.now();
    } finally {
      state.pending = null;
    }
  })();

  return state.pending;
}

async function ensureLoaded(level) {
  const sources = SENSITIVITY_SOURCES[level] || SENSITIVITY_SOURCES.medium;
  await Promise.allSettled(sources.map((name) => refreshSource(name)));
}

/**
 * Check whether host is flagged by the threat lists appropriate for the level
 * @param {string} host
 * @param {"low"|"medium"|"high"} [level]
 */
async function checkDomain(host, level = "medium") {
  const normalized = String(host || "").toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (!normalized) return { malicious: false };

  const levelName = SENSITIVITY_SOURCES[level] ? level : "medium";
  await ensureLoaded(levelName);
  const sources = SENSITIVITY_SOURCES[levelName];

  const parts = normalized.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join(".");
    for (const source of sources) {
      if (sourceState[source].set.has(candidate)) {
        return { malicious: true, source, reason: SOURCE_LABELS[source] || source, domain: candidate };
      }
    }
  }

  if (levelName === "high") {
    const tld = parts[parts.length - 1];
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(normalized) || normalized.includes(":")) {
      return { malicious: true, source: "suspicious_host", reason: "IP address link", domain: normalized };
    }
    if (parts.some((part) => part.startsWith("xn--"))) {
      return { malicious: true, source: "suspicious_host", reason: "punycode host", domain: normalized };
    }
    if (URL_SHORTENERS.has(normalized)) {
      return { malicious: true, source: "shortener", reason: "link shortener", domain: normalized };
    }
    if (SUSPICIOUS_TLDS.has(tld)) {
      return { malicious: true, source: "suspicious_host", reason: `high-risk .${tld} TLD`, domain: normalized };
    }
  }

  return { malicious: false };
}

/**
 * Extract domain names from message content
 * @param {string} content
 * @returns {string[]}
 */
function extractDomains(content) {
  const text = String(content || "");
  const found = new Set();
  const regex =
    /(?:https?:\/\/|www\.)[^\s<>"'`]+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi;
  const matches = text.match(regex) || [];

  for (const rawMatch of matches) {
    let candidate = rawMatch.replace(/[),.;!?]+$/g, "");
    if (!/^https?:\/\//i.test(candidate)) candidate = `https://${candidate}`;
    try {
      const url = new URL(candidate);
      const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
      if (host && host.includes(".")) found.add(host);
    } catch {
      // ignore malformed links
    }
  }

  return [...found];
}

function getSourceSummary(level = "medium") {
  const levelName = SENSITIVITY_SOURCES[level] ? level : "medium";
  return SENSITIVITY_SOURCES[levelName].map((name) => SOURCES[name].label);
}

module.exports = {
  SENSITIVITY_LEVELS: ["low", "medium", "high"],
  checkDomain,
  extractDomains,
  getSourceSummary,
};
