const { createCanvas } = require("@napi-rs/canvas");
const { loadAvatar, grayscale, tint, toBuffer } = require("./avatar");
const { fitFont } = require("./fonts");

const W = 800;
const H = 1050;
const PAPER = "#DEC496";
const INK = "#462814";
const DARK = "#28140A";
const BLOOD = "#781E14";

/**
 * Put an avatar on a WANTED poster
 * @param {string|Buffer} avatar
 * @param {string} name
 * @param {string} bounty
 */
async function wanted(avatar, name, bounty) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgb(90, 60, 30)";
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, W - 30, H - 30);

  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.font = "150px ImgSerifItalic";
  ctx.fillText("WANTED", W / 2, 40);

  const portrait = grayscale(await loadAvatar(avatar, 560));
  tint(portrait, [60, 35, 15], [222, 196, 150]);
  ctx.drawImage(portrait, 120, 230);

  ctx.strokeStyle = "rgb(70, 40, 20)";
  ctx.lineWidth = 6;
  ctx.strokeRect(116, 226, 568, 568);

  ctx.fillStyle = INK;
  ctx.font = "46px ImgSans";
  ctx.fillText("DEAD OR ALIVE", W / 2, 820);

  const nameSize = fitFont(ctx, name, "ImgSerifItalic", W - 100, 70);
  ctx.font = `${nameSize}px ImgSerifItalic`;
  ctx.fillStyle = DARK;
  ctx.fillText(name, W / 2, 885);

  ctx.font = "44px ImgSans";
  ctx.fillStyle = BLOOD;
  ctx.fillText(bounty, W / 2, 962);

  return toBuffer(canvas);
}

module.exports = {
  wanted,
};
