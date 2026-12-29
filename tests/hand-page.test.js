import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { table } from '../web/models.js';
import { encoded } from '../ocr/hand-latin-data.js';
import { createHandwritingReader, pageBox } from '../ocr/hand-page.js';
import { localPaper } from '../ocr/hand-paper.js';
import { photoLines } from '../ocr/hand-photo.js';
import { mixedLine } from '../ocr/hand-script.js';

test('5 KPC files and a compact vocabulary, no long predictor, and wrapped 64-bit powers', async () => {
  const files = new Map();
  const reader = await createHandwritingReader(async (path) => {
    const bytes = await readFile(path);
    files.set(path, bytes.length);
    return bytes;
  });
  const kpcs = Array.from(files.keys()).filter((p) => p.endsWith('.kpc'));
  assert.equal(kpcs.length, 5);
  assert.equal(kpcs.includes('models/packed/long.kpc'), false);
  assert.equal(
    kpcs.reduce((n, p) => n + files.get(p), 0),
    1888618,
  );
  assert.equal(files.get('models/packed/terms.bin'), 273151);
  assert.equal(atob(encoded).length, 98080);
  for (const seed of [32, 43, 64, 127, 255]) {
    let power = 1n;
    for (let exponent = 1; exponent <= 20; exponent++) {
      power = BigInt.asUintN(64, power * BigInt(seed));
      if (exponent >= 11)
        assert.equal(
          table[10 * seed + exponent - 11],
          Number(power >= 2n ** 63n ? power - 2n ** 64n : power) / 2 ** 63,
        );
    }
  }
  const blank = new Uint8ClampedArray(64 * 128 * 4).fill(255);
  assert.deepEqual(reader(blank, 64, 128), { kind: 'text', vertical: false, text: '', lines: [] });
  assert.throws(() => reader(new Float32Array(blank.length), 64, 128), TypeError);
  assert.throws(() => reader(blank, 63, 128));
});

test('inverse shear clips the bounds and uses the writing axis', () => {
  assert.deepEqual(
    pageBox(
      { origin: 4, cross: 5, slope: 0.25, vertical: false },
      { x: 0, y: 1, width: 9, height: 6 },
      30,
      14,
    ),
    { x: 4, y: 7, width: 9, height: 7 },
  );
  assert.deepEqual(
    pageBox(
      { origin: 4, cross: 5, slope: -0.25, vertical: true },
      { x: 1, y: 0, width: 6, height: 9 },
      30,
      14,
    ),
    { x: 3, y: 4, width: 8, height: 9 },
  );
});

test('rotation-independent long vowel rule, upright kana, empty line', () => {
  const line = { vertical: true };
  const cells = ['カ', '一', 'ド'].map((c, i) => ({
    plain: c,
    choices: [c],
    x: 3,
    y: 20 * i,
    width: i === 1 ? 2 : 18,
    height: 18,
  }));
  assert.deepEqual(
    mixedLine(line, cells).map((g) => g.choices[0]),
    ['カ', 'ー', 'ド'],
  );
  assert.deepEqual(mixedLine(line, []), []);
});

test('photo extraction agrees for positive, reversed and offset grey input', () => {
  for (const h of [180, 234]) {
    const w = 360,
      rgba = new Uint8ClampedArray(w * h * 4).fill(255);
    function image(c, b) {
      for (let p = 0; p < w * h; p++) {
        const x = p % w,
          y = Math.floor(p / w);
        const u = (x - 30) % 33,
          v = (y - 25) % 42;
        const dark =
          x >= 30 &&
          x < 326 &&
          y >= 25 &&
          y < 151 &&
          u < 22 &&
          v < 23 &&
          (u < 3 || v < 3 || u > 18 || v > 19 || v === 12);
        const grey = dark ? 18 : 100;
        rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = c * grey + b;
      }
      return { page: photoLines(rgba, w, h), local: localPaper(rgba, w, h, 27) };
    }
    const page = image(1, 0);
    assert.ok(page.page.lines.length);
    if (h === 234) assert.ok(page.local?.lines.length);
    assert.deepEqual(image(-1, 255), page);
    assert.deepEqual(image(2, 17), page);
  }
});
