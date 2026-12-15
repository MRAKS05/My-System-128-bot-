const { parse: parseTwemoji } = require("twemoji-parser");

const MENTION_OPEN = "\u0001";
const MENTION_CLOSE = "\u0002";
const MAX_CHARS = 400;
const MAX_LINES = 8;

const SEGMENT_RE = new RegExp(
  MENTION_OPEN + "(.*?)" + MENTION_CLOSE + "|<(a?):(\\w+):(\\d+)>",
  "gs"
);
const MENTION_RE = /<(@!?|@&|#)(\d+)>|<\/(\w+):(\d+)>|<t:(\d+)(?::[tTdDfFR])?>|@(everyone|here)/g;

/**
 * Remove Discord markdown while keeping the words
 * @param {string} text
 */
function stripMarkdown(text) {
  let out = String(text || "");
  out = out.replace(/```(?:\w+\n)?([\s\S]*?)```/g, "$1");
  out = out.replace(/`([^`]*)`/g, "$1");
  out = out.replace(/\|\|([\s\S]+?)\|\|/g, "$1");
  out = out.replace(/~~([\s\S]+?)~~/g, "$1");
  out = out.replace(/__([\s\S]+?)__/g, "$1");
  out = out.replace(/\*\*\*([\s\S]+?)\*\*\*/g, "$1");
  out = out.replace(/\*\*([\s\S]+?)\*\*/g, "$1");
  out = out.replace(/(?<![\w*])\*(?!\s)([\s\S]+?)(?<!\s)\*(?![\w*])/g, "$1");
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1");
  out = out.replace(/^\s*(?:#{1,3}|-#|>{1,3})\s+/gm, "");
  return out;
}

/**
 * Resolve mentions to sentinel-wrapped readable names
 * @param {import('discord.js').Message} message
 * @param {string} text
 */
function resolveMentions(message, text) {
  const guild = message.guild;
  const users = new Map();
  for (const user of message.mentions?.users?.values() || []) users.set(user.id, user);

  return String(text || "").replace(MENTION_RE, (match, type, id, command, commandId, timestamp, everyone) => {
    if (type) {
      if (type === "@&") {
        const role = guild?.roles?.cache?.get(id);
        return MENTION_OPEN + "@" + (role?.name || "deleted-role") + MENTION_CLOSE;
      }
      if (type === "#") {
        const channel = guild?.channels?.cache?.get(id);
        return MENTION_OPEN + "#" + (channel?.name || "unknown") + MENTION_CLOSE;
      }

      const user =
        users.get(id) || guild?.members?.cache?.get(id)?.user || message.client?.users?.cache?.get(id) || null;
      return MENTION_OPEN + "@" + (user?.username || "unknown-user") + MENTION_CLOSE;
    }

    if (command) return MENTION_OPEN + "/" + command + MENTION_CLOSE;

    if (timestamp) {
      const date = new Date(Number.parseInt(timestamp, 10) * 1000);
      if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 16).replace("T", " ");
    }

    if (everyone) return MENTION_OPEN + "@" + everyone + MENTION_CLOSE;
    return match;
  });
}

/**
 * Collapse whitespace and truncate
 * @param {string} text
 */
function cleanText(text) {
  let out = String(text || "").replace(/https?:\/\/\S+/g, "[link]");
  const lines = out
    .split("\n")
    .map((line) => line.replace(/[ \t\r\f\v]+/g, " ").trim())
    .filter(Boolean)
    .slice(0, MAX_LINES);

  out = lines.join("\n");
  if (out.length > MAX_CHARS) {
    let cut = out.slice(0, MAX_CHARS - 1);
    const opens = (cut.match(new RegExp(MENTION_OPEN, "g")) || []).length;
    const closes = (cut.match(new RegExp(MENTION_CLOSE, "g")) || []).length;
    if (opens > closes) cut = cut.slice(0, cut.lastIndexOf(MENTION_OPEN));
    out = cut.trimEnd() + "…";
  }

  return out;
}

/**
 * Twemoji file code for an emoji
 * @param {string} emoji
 */
function twemojiCode(emoji) {
  let codepoints = [...emoji].map((char) => char.codePointAt(0));
  if (!codepoints.includes(0x200d)) codepoints = codepoints.filter((code) => code !== 0xfe0f);
  return codepoints.map((code) => code.toString(16)).join("-");
}

/**
 * Split text into text, mention and emoji segments
 * @param {string} text
 */
function parseSegments(text) {
  const out = [];

  const addText = (value) => {
    let position = 0;
    const entities = parseTwemoji(value, { assetType: "png" });
    for (const entity of entities) {
      const [start, end] = entity.indices;
      if (start > position) out.push(["t", value.slice(position, start)]);
      out.push(["e", "u:" + twemojiCode(entity.text), entity.text]);
      position = end;
    }
    if (position < value.length) out.push(["t", value.slice(position)]);
  };

  let position = 0;
  for (const match of text.matchAll(SEGMENT_RE)) {
    if (match.index > position) addText(text.slice(position, match.index));
    if (match[1] !== undefined) out.push(["m", match[1]]);
    else out.push(["e", "c:" + match[4], ":" + match[3] + ":"]);
    position = match.index + match[0].length;
  }
  if (position < text.length) addText(text.slice(position));

  return out;
}

/**
 * Unique emoji keys from segments
 * @param {Array} segments
 */
function emojiKeys(segments) {
  return [...new Set(segments.filter((segment) => segment[0] === "e").map((segment) => segment[1]))];
}

module.exports = {
  MENTION_OPEN,
  MENTION_CLOSE,
  MAX_CHARS,
  MAX_LINES,
  stripMarkdown,
  resolveMentions,
  cleanText,
  parseSegments,
  emojiKeys,
};
