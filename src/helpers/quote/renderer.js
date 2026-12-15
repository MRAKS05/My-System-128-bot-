const fs = require("fs");
const path = require("path");
const fetch = require("node-fetch");
const { createCanvas, GlobalFonts, loadImage } = require("@napi-rs/canvas");
const { MAX_LINES, stripMarkdown, resolveMentions, cleanText, parseSegments, emojiKeys } = require("./text");
const { fetchEmojiImages } = require("./emoji");

const FONT_DIR = path.join(__dirname, "../../assets/fonts");

const FONT_FILES = {
  QTSansR: "NotoSans-Regular.ttf",
  QTSansI: "NotoSans-Italic.ttf",
  QTSansB: "NotoSans-Bold.ttf",
  QTSansBI: "NotoSans-BoldItalic.ttf",
  QTSerifR: "NotoSerif-Regular.ttf",
  QTSerifI: "NotoSerif-Italic.ttf",
  QTSerifB: "NotoSerif-Bold.ttf",
  QTSerifBI: "NotoSerif-BoldItalic.ttf",
};

const THEMES = {
  dark: {
    bg: "#000000",
    text: "#FFFFFF",
    secondary: "#9AA0A6",
    mentionBg: "rgb(44,50,120)",
    mentionFg: "rgb(201,205,251)",
  },
  light: {
    bg: "#FFFFFF",
    text: "#111111",
    secondary: "#5A5A5A",
    mentionBg: "rgb(222,229,255)",
    mentionFg: "rgb(44,50,120)",
  },
};

const registered = new Set();
for (const [alias, file] of Object.entries(FONT_FILES)) {
  const fullPath = path.join(FONT_DIR, file);
  try {
    if (fs.existsSync(fullPath) && GlobalFonts.registerFromPath(fullPath, alias)) registered.add(alias);
  } catch {
    // a missing face falls back to the regular face below
  }
}

/**
 * Pick the exact registered face for the requested style
 * @param {object} prefs
 */
function pickFace(prefs) {
  const family = prefs.font === "sans" ? "Sans" : "Serif";
  const regular = `QT${family}R`;
  const wanted = prefs.bold
    ? `QT${family}${prefs.italic ? "BI" : "B"}`
    : `QT${family}${prefs.italic ? "I" : "R"}`;

  return registered.has(wanted) ? wanted : regular;
}

/**
 * @param {import('@napi-rs/canvas').SKRSContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {number} radius
 */
function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Build the square avatar canvas (cover-cropped, optional grayscale and fade)
 * @param {Buffer|null} buffer
 * @param {number} size
 * @param {string} mode
 * @param {"right"|"down"} direction
 */
async function buildAvatar(buffer, size, mode, direction) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#1A1A1A";
  ctx.fillRect(0, 0, size, size);

  if (buffer) {
    const image = await loadImage(buffer);
    const scale = Math.max(size / image.width, size / image.height);
    const sw = size / scale;
    const sh = size / scale;
    ctx.drawImage(
      image,
      (image.width - sw) / 2,
      (image.height - sh) / 2,
      sw,
      sh,
      0,
      0,
      size,
      size
    );
  }

  if (mode !== "color") {
    const data = ctx.getImageData(0, 0, size, size);
    for (let i = 0; i < data.data.length; i += 4) {
      const lum = data.data[i] * 0.299 + data.data[i + 1] * 0.587 + data.data[i + 2] * 0.114;
      data.data[i] = lum;
      data.data[i + 1] = lum;
      data.data[i + 2] = lum;
    }
    ctx.putImageData(data, 0, 0);
  }

  if (mode === "faded" || mode === "color") {
    const data = ctx.getImageData(0, 0, size, size);
    const start = Math.floor(size * 0.35);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const progress = direction === "right" ? x : y;
        if (progress <= start) continue;
        const alpha = Math.pow(1 - (progress - start) / (size - start), 1.6);
        data.data[(y * size + x) * 4 + 3] = Math.round(255 * alpha);
      }
    }
    ctx.putImageData(data, 0, 0);
  }

  return canvas;
}

/**
 * Split segments into chunks (words and mentions), null means a forced line break
 * @param {Array} segments
 */
function toChunks(segments) {
  const chunks = [];
  let current = [];

  const flush = () => {
    if (current.length) {
      chunks.push(current);
      current = [];
    }
  };

  for (const segment of segments) {
    if (segment[0] === "t") {
      for (const part of segment[1].split(/( +|\n)/)) {
        if (!part) continue;
        if (part === "\n") {
          flush();
          chunks.push(null);
        } else if (/^\s+$/.test(part)) {
          flush();
        } else {
          current.push(["w", part]);
        }
      }
    } else if (segment[0] === "m") {
      current.push(["m", segment[1]]);
    } else {
      current.push(["e", segment[1], segment[2]]);
    }
  }

  flush();
  return chunks;
}

/**
 * @param {import('@napi-rs/canvas').SKRSContext2D} ctx
 * @param {Array} token
 * @param {number} size
 */
function tokenWidth(ctx, token, size) {
  if (token[0] === "w") return ctx.measureText(token[1]).width;
  if (token[0] === "m") return ctx.measureText(token[1]).width + size * 0.3;
  return size * 1.12;
}

function splitLong(ctx, chunk, size, maxWidth) {
  const pieces = [];
  let current = [];
  let width = 0;

  for (const token of chunk) {
    const parts = token[0] === "w" && tokenWidth(ctx, token, size) > maxWidth ? [...token[1]] : [token[1]];
    for (const part of parts) {
      const next = token[0] === "w" ? ["w", part] : token;
      const partWidth = tokenWidth(ctx, next, size);
      if (current.length && width + partWidth > maxWidth) {
        pieces.push(current);
        current = [];
        width = 0;
      }
      current.push(next);
      width += partWidth;
    }
  }

  if (current.length) pieces.push(current);
  return pieces;
}

function wrapChunks(ctx, chunks, size, maxWidth) {
  const space = ctx.measureText(" ").width;
  const lines = [];
  let line = [];
  let width = 0;

  for (const chunk of chunks) {
    if (chunk === null) {
      lines.push(line);
      line = [];
      width = 0;
      continue;
    }

    const chunkWidth = chunk.reduce((sum, token) => sum + tokenWidth(ctx, token, size), 0);
    const pieces = chunkWidth > maxWidth ? splitLong(ctx, chunk, size, maxWidth) : [chunk];

    for (const piece of pieces) {
      const pieceWidth = piece.reduce((sum, token) => sum + tokenWidth(ctx, token, size), 0);
      if (line.length && width + space + pieceWidth > maxWidth) {
        lines.push(line);
        line = [];
        width = 0;
      }
      width += (line.length ? space : 0) + pieceWidth;
      line.push(piece);
    }
  }

  if (line.length || !lines.length) lines.push(line);
  return lines;
}

function lineWidth(ctx, line, size) {
  const space = ctx.measureText(" ").width;
  return line.reduce((sum, chunk) => sum + chunk.reduce((s, token) => s + tokenWidth(ctx, token, size), 0), 0) +
    space * Math.max(0, line.length - 1);
}

/**
 * Wrap segments and cut overflow cleanly with an ellipsis
 * @param {import('@napi-rs/canvas').SKRSContext2D} ctx
 * @param {Array} chunks
 * @param {number} size
 * @param {number} maxWidth
 */
function fitWrapped(ctx, chunks, size, maxWidth) {
  let list = chunks;
  let wrapped = wrapChunks(ctx, list, size, maxWidth);
  if (wrapped.length <= MAX_LINES) return wrapped;

  let truncated = false;
  while (wrapped.length > MAX_LINES && list.length > 1) {
    list = list.slice(0, -1);
    while (list.length && list[list.length - 1] === null) list = list.slice(0, -1);
    truncated = true;
    wrapped = wrapChunks(ctx, list, size, maxWidth);
  }
  wrapped = wrapped.slice(0, MAX_LINES);

  if (truncated && wrapped.length) {
    const last = wrapped[wrapped.length - 1];
    const space = ctx.measureText(" ").width;
    const widthOf = (line) =>
      line.reduce((sum, chunk) => sum + chunk.reduce((s, token) => s + tokenWidth(ctx, token, size), 0), 0) +
      space * Math.max(0, line.length - 1);
    const ellipsis = [["w", "…"]];

    while (last.length > 0 && widthOf([...last, ellipsis]) > maxWidth) last.pop();
    if (last.length === 0 || widthOf([...last, ellipsis]) <= maxWidth) last.push(ellipsis);
    else last[last.length - 1] = ellipsis;
  }

  return wrapped;
}

/**
 * Render a quote image
 * @param {Object} source
 * @param {Array|string} source.content
 * @param {string} source.displayName
 * @param {string} source.username
 * @param {Buffer|null} source.avatarBuffer
 * @param {Object} prefs
 * @param {Map<string, Buffer>} emojis
 */
async function renderQuote(source, prefs, emojis = new Map()) {
  const wide = prefs.ratio !== "square";
  const W = wide ? 1200 : 1080;
  const H = wide ? 630 : 1080;
  const theme = THEMES.dark;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  if (wide) {
    // full-height avatar on the left, fading into the background (Rusty style)
    const avatar = await buildAvatar(source.avatarBuffer || null, H, prefs.avatar, "right");
    ctx.drawImage(avatar, 0, 0);
  } else {
    const avatarSize = 200;
    const avatarX = W / 2;
    const avatarY = 210;
    const avatar = await buildAvatar(source.avatarBuffer || null, avatarSize, prefs.avatar, "down");

    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, avatarX - avatarSize / 2, avatarY - avatarSize / 2);
    ctx.restore();
  }

  let segments = Array.isArray(source.content) ? source.content : parseSegments(source.content || "");

  const fixed = [];
  for (const segment of segments) {
    if (segment[0] === "e" && !emojis.has(segment[1])) {
      if (segment[1].startsWith("c:")) fixed.push(["t", segment[2]]);
    } else {
      fixed.push(segment);
    }
  }

  const empty = !fixed.some((segment) => segment[0] !== "t" || segment[1].trim());
  if (empty) fixed.push(["t", "No text content"]);
  segments = prefs.marks ? [["t", "“"], ...fixed, ["t", "”"]] : fixed;

  const face = pickFace(empty ? { ...prefs, italic: true } : prefs);
  const area = wide
    ? { left: 600, right: 1150, top: 70, bottom: 560 }
    : { left: 100, right: 980, top: 380, bottom: 1010 };
  const authorHeight = 100;
  const maxTextHeight = area.bottom - area.top - authorHeight;
  const maxWidth = area.right - area.left;

  let size = 16;
  let lines = [];
  let lineHeight = 21;
  const chunks = toChunks(segments);

  for (let candidate = 64; candidate >= 16; candidate -= 2) {
    ctx.font = `${candidate}px ${face}`;
    const wrapped = wrapChunks(ctx, chunks, candidate, maxWidth);
    const height = Math.round(candidate * 1.3);
    if (wrapped.length <= MAX_LINES && height * wrapped.length <= maxTextHeight) {
      size = candidate;
      lines = wrapped;
      lineHeight = height;
      break;
    }
  }

  if (!lines.length) {
    ctx.font = `${size}px ${face}`;
    lineHeight = Math.round(size * 1.3);
    lines = fitWrapped(ctx, chunks, size, maxWidth).slice(0, MAX_LINES);
  }

  const blockHeight = lineHeight * lines.length + authorHeight;
  let y = area.top + Math.max(0, (area.bottom - area.top - blockHeight) / 2);
  const center = (area.left + area.right) / 2;
  const space = ctx.measureText(" ").width;
  const emojiPx = Math.round(size * 1.0);
  const emojiCache = new Map();

  for (const line of lines) {
    let x = center - lineWidth(ctx, line, size) / 2;
    const baseline = y + size;

    for (let i = 0; i < line.length; i++) {
      if (i) x += space;

      for (const token of line[i]) {
        const width = tokenWidth(ctx, token, size);

        if (token[0] === "w") {
          ctx.fillStyle = theme.text;
          ctx.fillText(token[1], x, baseline);
        } else if (token[0] === "m") {
          const pad = size * 0.15;
          ctx.fillStyle = theme.mentionBg;
          roundRect(ctx, x, baseline - size * 0.82, width, size * 1.25, Math.max(3, Math.floor(size / 7)));
          ctx.fill();
          ctx.fillStyle = theme.mentionFg;
          ctx.fillText(token[1], x + pad, baseline);
        } else {
          const buffer = emojis.get(token[1]);
          if (buffer) {
            if (!emojiCache.has(token[1])) emojiCache.set(token[1], await loadImage(buffer));
            ctx.drawImage(emojiCache.get(token[1]), x + size * 0.06, baseline - emojiPx * 0.86, emojiPx, emojiPx);
          } else if (token[2]) {
            ctx.fillStyle = theme.text;
            ctx.fillText(token[2], x, baseline);
          }
        }

        x += width;
      }
    }

    y += lineHeight;
  }

  {
    const nameFace = pickFace({ font: "serif", bold: false, italic: true });
    const userFace = pickFace({ font: "sans", bold: false, italic: false });

    y += 30;
    ctx.font = `30px ${nameFace}`;
    ctx.fillStyle = theme.text;
    ctx.textAlign = "center";
    ctx.fillText(`- ${source.displayName}`, center, y + 26);

    y += 40;
    ctx.font = `22px ${userFace}`;
    ctx.fillStyle = theme.secondary;
    ctx.fillText(`@${source.username}`, center, y + 20);
    ctx.textAlign = "left";
  }

  return canvas.encode("png");
}

/**
 * Download an avatar as a PNG buffer
 * @param {string} url
 */
async function fetchAvatar(url) {
  if (!url) return null;
  try {
    const response = await fetch(url, { timeout: 8000 });
    if (!response.ok) return null;
    return await response.buffer();
  } catch {
    return null;
  }
}

/**
 * Turn a message into the render-independent quote source
 * @param {import('discord.js').Message} target
 */
function buildSource(target) {
  const text = cleanText(resolveMentions(target, stripMarkdown(target.content || "")));

  return {
    content: parseSegments(text),
    displayName: target.member?.displayName || target.author.globalName || target.author.username,
    username: target.author.username,
    avatarURL: target.author.displayAvatarURL({ extension: "png", size: 512 }),
  };
}

/**
 * Render a stored quote source with fresh emoji and avatar assets
 * @param {object} source
 * @param {object} prefs
 */
async function renderSource(source, prefs) {
  const segments = Array.isArray(source.content) ? source.content : parseSegments(source.content || "");
  const [emojis, avatarBuffer] = await Promise.all([
    fetchEmojiImages(emojiKeys(segments)),
    fetchAvatar(source.avatarURL),
  ]);

  return renderQuote({ ...source, content: segments, avatarBuffer }, prefs, emojis);
}

module.exports = {
  renderQuote,
  buildSource,
  renderSource,
};
