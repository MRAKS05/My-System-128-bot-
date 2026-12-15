const path = require("path");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { loadAvatar, circular, toBuffer } = require("./avatar");

const BODY_PATH = path.join(__dirname, "../../assets/img/mpreg_body.png");
const HEAD_D = 400;
const HEAD_X = 468;
const HEAD_Y = 215;

/**
 * Put an avatar on the pregnant-person emoji body
 * @param {string|Buffer} avatar
 */
async function mpreg(avatar) {
  const body = await loadImage(BODY_PATH);
  const width = body.width || 1024;
  const height = body.height || 1024;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  const head = circular(await loadAvatar(avatar, HEAD_D));

  ctx.save();
  if ("filter" in ctx) ctx.filter = "blur(8px)";
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.beginPath();
  ctx.ellipse(HEAD_X, HEAD_Y + 4, HEAD_D / 2 + 6, HEAD_D / 2 + 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.drawImage(body, 0, 0, width, height);

  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(HEAD_X, HEAD_Y, HEAD_D / 2 + 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.drawImage(head, HEAD_X - HEAD_D / 2, HEAD_Y - HEAD_D / 2);
  return toBuffer(canvas);
}

module.exports = {
  mpreg,
};
