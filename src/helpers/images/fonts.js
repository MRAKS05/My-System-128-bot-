const fs = require("fs");
const path = require("path");
const { GlobalFonts } = require("@napi-rs/canvas");

const FONT_DIR = path.join(__dirname, "../../assets/fonts");

const FACES = {
  ImgSans: "NotoSans-Regular.ttf",
  ImgSansBold: "NotoSans-Bold.ttf",
  ImgSerifItalic: "NotoSerif-Italic.ttf",
  ImgSerifBoldItalic: "NotoSerif-BoldItalic.ttf",
};

for (const [alias, file] of Object.entries(FACES)) {
  const fullPath = path.join(FONT_DIR, file);
  if (!fs.existsSync(fullPath)) continue;
  try {
    GlobalFonts.registerFromPath(fullPath, alias);
  } catch {
    // missing font faces fall back to the canvas default
  }
}

/**
 * Choose the largest face size that fits the available width
 * @param {import('@napi-rs/canvas').SKRSContext2D} ctx
 * @param {string} text
 * @param {string} family
 * @param {number} maxWidth
 * @param {number} start
 * @param {number} [stop]
 */
function fitFont(ctx, text, family, maxWidth, start, stop = 14) {
  for (let size = start; size > stop; size -= 2) {
    ctx.font = `${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
  }

  ctx.font = `${stop}px ${family}`;
  return stop;
}

module.exports = {
  FACES,
  fitFont,
};
