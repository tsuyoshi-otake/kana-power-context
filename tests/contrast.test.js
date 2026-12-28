import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paperMask } from '../ocr/contrast.js';

// Slow counterpart of proof/Contrast.lean. Deliberately avoid the production
// integral image, the signed-threshold shortcut and Number multiplication
// for the final score.
function oracle(rgba, w, h, t) {
  const gray = Array.from(
    { length: w * h },
    (_, i) => 77 * rgba[4 * i] + 150 * rgba[4 * i + 1] + 29 * rgba[4 * i + 2],
  );
  const r = Math.max(9, Math.min(52, Math.round(Math.min(w, h) / 46)));
  const width = Math.min(w, 2 * r + 1),
    height = Math.min(h, 2 * r + 1);
  const residuals = gray.map((v, i) => {
    const x0 = Math.min(w - width, Math.max(0, (i % w) - r));
    const y0 = Math.min(h - height, Math.max(0, Math.floor(i / w) - r));
    let sum = 0;
    for (let y = y0; y < y0 + height; y++)
      for (let x = x0; x < x0 + width; x++) sum += v - gray[y * w + x];
    return sum;
  });
  const pivot = BigInt(residuals.reduceRight((p, x) => (Math.abs(p) > Math.abs(x) ? p : x), 0));
  return Uint8Array.from(residuals, (d) =>
    pivot * (255n * BigInt(d) - BigInt(t) * pivot) > 0n ? 255 : 0,
  );
}

test('exact exposure, contrast and negative invariance on 128 reproducible RGB inputs', () => {
  let seed = 157;
  const random = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  for (let trial = 0; trial < 128; trial++) {
    const w = 8 + random(43),
      h = 8 + random(39),
      t = 1 + random(254);
    const input = Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) =>
      i % 4 === 3 ? 255 : 2 * random(59),
    );
    const original = paperMask(input, w, h, t);
    assert.deepEqual(original, oracle(input, w, h, t));
    for (const [c, b] of [
      [1, 90],
      [2, 0],
      [0.5, 15],
      [-1, 255],
      [-2, 246],
    ]) {
      const changed = input.map((v, i) => (i % 4 === 3 ? v : c * v + b));
      assert.deepEqual(paperMask(changed, w, h, t), original);
    }
  }
});

test('constant images, exact ties, transparent canvas and size limits', () => {
  for (const level of [0, 128, 255]) {
    const pixels = new Uint8ClampedArray(256).fill(level);
    for (let i = 3; i < 256; i += 4) pixels[i] = 255;
    assert.ok(paperMask(pixels, 8, 8).every((x) => !x));
  }
  const half = Uint8ClampedArray.from({ length: 256 }, (_, i) => (i < 128 && i % 4 !== 3 ? 0 : 255));
  const first = paperMask(half, 8, 8);
  assert.deepEqual(
    first,
    Uint8Array.from({ length: 64 }, (_, i) => (i < 32 ? 255 : 0)),
  );
  assert.deepEqual(
    first,
    paperMask(
      half.map((v, i) => (i % 4 === 3 ? v : 255 - v)),
      8,
      8,
    ),
  );
  assert.ok(!paperMask(new Uint8ClampedArray(256), 8, 8).some(Boolean));
  assert.throws(() => paperMask(half, 4500, 4500));
  assert.throws(() => paperMask(half, 8, 8, 2.5));
});
