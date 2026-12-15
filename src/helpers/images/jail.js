const { loadAvatar, grayscale, toBuffer } = require("./avatar");

const SIZE = 800;

/**
 * Lock an avatar behind bars
 * @param {string|Buffer} avatar
 */
async function jail(avatar) {
  const img = grayscale(await loadAvatar(avatar, SIZE));
  const ctx = img.getContext("2d");

  for (let x = 40; x < SIZE; x += 110) {
    ctx.fillStyle = "rgb(40, 40, 40)";
    ctx.fillRect(x, 0, 26, SIZE);
    ctx.fillStyle = "rgb(110, 110, 110)";
    ctx.fillRect(x + 4, 0, 5, SIZE);
  }

  for (const y of [60, SIZE - 90]) {
    ctx.fillStyle = "rgb(40, 40, 40)";
    ctx.fillRect(0, y, SIZE, 30);
  }

  return toBuffer(img);
}

module.exports = {
  jail,
};
