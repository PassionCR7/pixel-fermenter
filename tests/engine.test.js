"use strict";

const assert = require("node:assert/strict");
const { buildPalette, nearestColorIndex, quantizeImageData } = require("../pixel-engine.js");

function makeImage(width, height, painter) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const color = painter(x, y);
      data[index] = color[0];
      data[index + 1] = color[1];
      data[index + 2] = color[2];
      data[index + 3] = color.length > 3 ? color[3] : 255;
    }
  }
  return { width, height, data };
}

const gradient = makeImage(40, 30, (x, y) => [x * 6, y * 8, (x + y) * 3]);
const palette = buildPalette(gradient, 16);
assert.ok(palette.length > 1 && palette.length <= 16, "色板不得超过请求颜色数");
assert.ok(palette.every((color) => color.length === 3 && color.every((value) => value >= 0 && value <= 255)));

const quantizedA = quantizeImageData({ ...gradient, data: gradient.data.slice() }, { colorCount: 16, dither: 22 });
const quantizedB = quantizeImageData({ ...gradient, data: gradient.data.slice() }, { colorCount: 16, dither: 22 });
assert.deepEqual(quantizedA.imageData.data, quantizedB.imageData.data, "相同输入必须得到确定性结果");
assert.ok(quantizedA.palette.length <= 16);

const allowed = new Set(quantizedA.palette.map((color) => color.join(",")));
for (let index = 0; index < quantizedA.imageData.data.length; index += 4) {
  const key = [quantizedA.imageData.data[index], quantizedA.imageData.data[index + 1], quantizedA.imageData.data[index + 2]].join(",");
  assert.ok(allowed.has(key), "输出像素必须来自量化色板");
}

const transparent = makeImage(2, 1, (x) => x === 0 ? [200, 10, 20, 0] : [10, 200, 20, 255]);
const transparentResult = quantizeImageData(transparent, { colorCount: 8, dither: 40 });
assert.equal(transparentResult.imageData.data[3], 0, "透明像素必须保持透明");
assert.equal(transparentResult.imageData.data[7], 255, "不透明像素 alpha 不得改变");

const solid = makeImage(3, 3, () => [33, 77, 111]);
assert.deepEqual(buildPalette(solid, 256), [[33, 77, 111]], "纯色图只应生成一个色板颜色");
assert.equal(nearestColorIndex(250, 0, 0, [[0, 0, 0], [255, 10, 10]]), 1);

console.log("Pixel engine: 5 tests passed.");
