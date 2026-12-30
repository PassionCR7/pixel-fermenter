(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.PixelEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BAYER_4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5]
  ];

  function clampByte(value) {
    return Math.max(0, Math.min(255, Math.round(value)));
  }

  function channelRange(pixels, channel) {
    let min = 255;
    let max = 0;
    for (let i = 0; i < pixels.length; i += 1) {
      const value = pixels[i][channel];
      if (value < min) min = value;
      if (value > max) max = value;
    }
    return max - min;
  }

  function averageColor(pixels) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < pixels.length; i += 1) {
      r += pixels[i][0];
      g += pixels[i][1];
      b += pixels[i][2];
    }
    const count = Math.max(1, pixels.length);
    return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
  }

  function buildPalette(imageData, requestedColors) {
    const data = imageData.data || imageData;
    const pixelCount = Math.floor(data.length / 4);
    const sampleStride = Math.max(1, Math.ceil(pixelCount / 24000));
    const pixels = [];

    for (let pixel = 0; pixel < pixelCount; pixel += sampleStride) {
      const index = pixel * 4;
      if (data[index + 3] < 16) continue;
      pixels.push([data[index], data[index + 1], data[index + 2]]);
    }

    if (!pixels.length) return [[0, 0, 0]];

    const colorCount = Math.max(1, Math.min(256, Math.round(requestedColors || 256)));
    let boxes = [pixels];

    while (boxes.length < colorCount) {
      let splitIndex = -1;
      let splitChannel = 0;
      let bestScore = 0;
      let bestRange = 0;

      for (let i = 0; i < boxes.length; i += 1) {
        const box = boxes[i];
        if (box.length < 2) continue;
        const ranges = [channelRange(box, 0), channelRange(box, 1), channelRange(box, 2)];
        const channel = ranges.indexOf(Math.max(...ranges));
        const range = ranges[channel];
        const score = range * Math.sqrt(box.length);
        if (range > 0 && score > bestScore) {
          bestScore = score;
          bestRange = range;
          splitIndex = i;
          splitChannel = channel;
        }
      }

      if (splitIndex < 0 || bestRange === 0) break;
      const sorted = boxes[splitIndex].slice().sort((a, b) => a[splitChannel] - b[splitChannel]);
      const midpoint = Math.floor(sorted.length / 2);
      boxes.splice(splitIndex, 1, sorted.slice(0, midpoint), sorted.slice(midpoint));
    }

    return boxes.map(averageColor);
  }

  function nearestColorIndex(r, g, b, palette) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < palette.length; i += 1) {
      const dr = r - palette[i][0];
      const dg = g - palette[i][1];
      const db = b - palette[i][2];
      const distance = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    return bestIndex;
  }

  function quantizeImageData(imageData, options) {
    const settings = Object.assign({ colorCount: 256, dither: 0 }, options);
    const data = imageData.data;
    const width = imageData.width;
    const palette = buildPalette(imageData, settings.colorCount);
    const cache = new Map();

    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3];
      if (alpha < 16) {
        data[index] = 0;
        data[index + 1] = 0;
        data[index + 2] = 0;
        data[index + 3] = 0;
        continue;
      }

      const pixel = index / 4;
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      const threshold = ((BAYER_4[y % 4][x % 4] + 0.5) / 16 - 0.5) * settings.dither * 2.5;
      const r = clampByte(data[index] + threshold);
      const g = clampByte(data[index + 1] + threshold);
      const b = clampByte(data[index + 2] + threshold);
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let paletteIndex = cache.get(key);

      if (paletteIndex === undefined) {
        paletteIndex = nearestColorIndex(r, g, b, palette);
        cache.set(key, paletteIndex);
      }

      const color = palette[paletteIndex];
      data[index] = color[0];
      data[index + 1] = color[1];
      data[index + 2] = color[2];
    }

    return { imageData, palette };
  }

  return { buildPalette, nearestColorIndex, quantizeImageData };
});
