const fetch = require("node-fetch");
const FixedSizeMap = require("fixedsize-map");

const CACHE_SIZE = 400;
const cache = new FixedSizeMap(CACHE_SIZE);

const TWEMOJI_URLS = [
  "https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.0.3/assets/72x72/{code}.png",
  "https://raw.githubusercontent.com/jdecked/twemoji/main/assets/72x72/{code}.png",
];
const DISCORD_EMOJI_URL = "https://cdn.discordapp.com/emojis/{id}.png?size=96";

async function download(url) {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return await response.buffer();
  } catch {
    return null;
  }
}

/**
 * Fetch a single emoji as a PNG buffer
 * @param {string} key
 */
async function fetchOne(key) {
  if (cache.contains(key)) return cache.get(key);

  const [kind, value] = key.split(":");
  let buffer = null;

  if (kind === "c") {
    buffer = await download(DISCORD_EMOJI_URL.replace("{id}", value));
  } else {
    const codes = [value];
    if (value.includes("-fe0f")) codes.push(value.replace(/-fe0f/g, ""));

    for (const code of codes) {
      for (const template of TWEMOJI_URLS) {
        buffer = await download(template.replace("{code}", code));
        if (buffer) break;
      }
      if (buffer) break;
    }
  }

  cache.add(key, buffer);
  return buffer;
}

/**
 * Fetch emoji images for the given keys
 * @param {string[]} keys
 */
async function fetchEmojiImages(keys) {
  const images = new Map();
  await Promise.all(
    keys.slice(0, 40).map(async (key) => {
      const buffer = await fetchOne(key);
      if (buffer) images.set(key, buffer);
    })
  );
  return images;
}

module.exports = {
  fetchEmojiImages,
};
