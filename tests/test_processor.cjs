const assert = require("node:assert/strict");

// The processor is a browser IIFE. Its pure test helpers can be loaded in Node.
global.window = {};
require("../wardrobe/static/js/processor.js");
const { smoothAlpha, components } = window.WardrobeProcessor._test;

// Simulate crossed trouser legs joined at the waistband, with a transparent
// background gap between both legs. Edge softening must never fill that gap.
const width = 11;
const height = 12;
const alpha = new Uint8ClampedArray(width * height);
for (let y = 1; y < 5; y++) {
  for (let x = 2; x < 9; x++) alpha[y * width + x] = 255;
}
for (let y = 5; y < 11; y++) {
  for (let x = 2; x <= 4; x++) alpha[y * width + x] = 255;
  for (let x = 6; x <= 8; x++) alpha[y * width + x] = 255;
}
const mask = Uint8Array.from(alpha, value => value > 0 ? 1 : 0);
const found = components(mask, width, height);
assert.equal(found.components.length, 1, "both legs remain connected through the waistband");
const gapPixel = 8 * width + 5;
assert.equal(alpha[gapPixel], 0, "the gap starts transparent");
smoothAlpha(alpha, width, height);
assert.equal(alpha[gapPixel], 0, "edge smoothing must not paint background into a trouser gap");
assert.equal(alpha[8 * width + 3], 255, "garment pixels stay fully opaque");
console.log("Image processor alpha-gap regression passed.");
