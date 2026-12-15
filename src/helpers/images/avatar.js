const fetch = require("node-fetch");
const { createCanvas, loadImage } = require("@napi-rs/canvas");

/**
 * Download an image URL into a buffer
 * @param {string} url
 */
async function fetchImageBuffer(url) {
  const response = await fetch(url, { timeout: 8000 });
  if (!response.ok) throw new Error(`Image request failed: ${response.status}`);
  return await response.buffer();
}

/**
 * Cover-crop an avatar into a square canvas
 * @param {string|Buffer} input URL or raw image buffer
 * @param {number} size
 */
async function loadAvatar(input, size) {
  const buffer = Buffer.isBuffer(input) ? input : await fetchImageBuffer(input);
  const image = await loadImage(buffer);

  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");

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

  return canvas;
}

/**
 * Mask a canvas into a circle
 * @param {import('@napi-rs/canvas').Canvas} canvas
 */
function circular(canvas) {
  const out = createCanvas(canvas.width, canvas.height);
  const ctx = out.getContext("2d");
  ctx.drawImage(canvas, 0, 0);

  ctx.globalCompositeOperation = "destination-in";
  ctx.beginPath();
  ctx.arc(canvas.width / 2, canvas.height / 2, Math.min(canvas.width, canvas.height) / 2, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();

  return out;
}

/**
 * Desaturate a canvas in place
 * @param {import('@napi-rs/canvas').Canvas} canvas
 */
function grayscale(canvas) {
  const ctx = canvas.getContext("2d");
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < data.data.length; i += 4) {
    const lum = data.data[i] * 0.299 + data.data[i + 1] * 0.587 + data.data[i + 2] * 0.114;
    data.data[i] = lum;
    data.data[i + 1] = lum;
    data.data[i + 2] = lum;
  }

  ctx.putImageData(data, 0, 0);
  return canvas;
}

/**
 * Map luminance onto a two-colour ramp
 * @param {import('@napi-rs/canvas').Canvas} canvas
 * @param {[number, number, number]} low
 * @param {[number, number, number]} high
 */
function tint(canvas, low, high) {
  const ctx = canvas.getContext("2d");
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < data.data.length; i += 4) {
    const v = data.data[i] / 255;
    data.data[i] = low[0] + (high[0] - low[0]) * v;
    data.data[i + 1] = low[1] + (high[1] - low[1]) * v;
    data.data[i + 2] = low[2] + (high[2] - low[2]) * v;
  }

  ctx.putImageData(data, 0, 0);
  return canvas;
}

/**
 * @param {import('@napi-rs/canvas').Canvas} canvas
 */
function toBuffer(canvas) {
  return canvas.encode("png");
}

module.exports = {
  fetchImageBuffer,
  loadAvatar,
  circular,
  grayscale,
  tint,
  toBuffer,
};
