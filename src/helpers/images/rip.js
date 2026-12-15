const { createCanvas } = require("@napi-rs/canvas");
const { loadAvatar, grayscale, circular, toBuffer } = require("./avatar");
const { fitFont } = require("./fonts");

const W = 800;
const H = 900;

/**
 * Draw a rounded rectangle path
 * @param {import('@napi-rs/canvas').SKRSContext2D} ctx
 */
function stonePath(ctx) {
  const x = 150;
  const y = 120;
  const width = W - 300;
  const height = H - 230;
  const radius = 40;

  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

/**
 * Put an avatar on a gravestone
 * @param {string|Buffer} avatar
 * @param {string} name
 * @param {string} epitaph
 */
async function rip(avatar, name, epitaph) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "rgb(35, 40, 55)";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "rgb(40, 90, 40)";
  ctx.fillRect(0, H - 150, W, 150);

  ctx.fillStyle = "rgb(150, 150, 155)";
  ctx.beginPath();
  ctx.ellipse(W / 2, 220, 250, 200, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  stonePath(ctx);
  ctx.fill();

  ctx.fillStyle = "rgb(60, 60, 65)";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.font = "110px ImgSerifItalic";
  ctx.fillText("R.I.P.", W / 2, 90);

  const portrait = grayscale(await loadAvatar(avatar, 260));
  ctx.drawImage(circular(portrait), (W - 260) / 2, 250);

  const nameSize = fitFont(ctx, name, "ImgSerifItalic", W - 340, 56);
  ctx.font = `${nameSize}px ImgSerifItalic`;
  ctx.fillStyle = "rgb(45, 45, 50)";
  ctx.fillText(name, W / 2, 540);

  const epitaphSize = fitFont(ctx, epitaph, "ImgSans", W - 340, 32);
  ctx.font = `${epitaphSize}px ImgSans`;
  ctx.fillStyle = "rgb(70, 70, 75)";
  ctx.fillText(epitaph, W / 2, 620);

  return toBuffer(canvas);
}

module.exports = {
  rip,
};
