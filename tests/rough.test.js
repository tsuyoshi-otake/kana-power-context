import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { roughScores } from '../web/image.js';
import { segment } from '../ocr/layout.js';
import { trimTrails } from '../ocr/paper.js';
import { recognize } from '../kana.js';
import { assemble } from '../sdk/files.js';
import { measure } from '../benchmarks/score.mjs';

test('both SDKs reject non-boolean rough settings before creating a worker', async (t) => {
  // The standalone entry point is moved to the package root at assembly time.
  const folder = await mkdtemp(join(tmpdir(), 'kana-single-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const [file, bytes] of await assemble(readFile, true)) {
    const path = join(folder, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const { recognize: single } = await import(pathToFileURL(join(folder, 'kana-single/kana.js')));
  for (const api of [single, recognize])
    for (const rough of ['false', 1, null])
      await assert.rejects(api(null, { mode: 'single', rough }), /rough/);
});
test('strong readings avoid all extra inferences and blank retries are safe', () => {
  const skip = () => assert.fail('unexpected inference');
  const scores = Float32Array.of(1, 6, 2);
  const empty = new Uint8Array(4096);
  assert.equal(roughScores(skip, empty, scores), scores);
  const fallback = roughScores(skip, empty, [1, 1, 0]);
  assert.equal(fallback[0], fallback[1]);
  assert.ok(fallback.every(Number.isFinite) && fallback[1] > fallback[2]);
});
test('four independent, recentered views can overturn a close call without changing the input', () => {
  const ink = new Uint8Array(4096);
  for (let y = 8; y < 56; y++) ink.fill(255, y * 64 + 14, y * 64 + 18);
  ink.fill(255, 28 * 64 + 14, 28 * 64 + 54);
  const before = ink.slice(),
    first = [1, 1.1, 0],
    views = new Set();
  const scores = roughScores(
    (big, small, balanced) => {
      assert.equal(big.length, 4096);
      assert.equal(small.length, 1024);
      assert.equal(balanced, true);
      assert.ok(small.some(Boolean));
      views.add(Buffer.from(big).toString('base64'));
      return [6, 0, -1];
    },
    ink,
    first,
    true,
  );
  assert.equal(views.size, 4);
  assert.deepEqual(ink, before);
  assert.deepEqual(first, [1, 1.1, 0]);
  assert.ok(scores[0] > scores[1] && scores[1] > scores[2]);
});
function boxes(thickness) {
  const w = 200,
    h = 160;
  const pixels = new Uint8ClampedArray(w * h * 4).fill(255);
  function stroke(x, y, width, height) {
    for (let j = y; j < y + height; j++)
      for (let i = x; i < x + width; i++) {
        const k = (j * w + i) * 4;
        pixels.fill(0, k, k + 3);
      }
  }
  for (const x of [25, 94]) {
    stroke(x, 54, 5, 48);
    stroke(x + 41, 54, 5, 48);
    for (const y of [54, 75, 97]) stroke(x, y, 46, 5);
  }
  stroke(71, 71, 23, thickness);
  return { w, h, pixels };
}
test('text mode separates thin and uniform joins and preserves original coordinates', () => {
  for (const size of [1, 2, 3, 4]) {
    const { w, h, pixels } = boxes(size);
    const original = pixels.slice();
    const plain = segment(pixels, w, h, { deskew: false });
    assert.deepEqual(segment(pixels, w, h, { rough: false, deskew: false }), plain);
    const result = segment(pixels, w, h, { rough: true, deskew: false });
    assert.equal(result.pitch, 0);
    assert.equal(result.count, 2);
    const [a, b] = result.lines[0];
    assert.equal(a.x, 25);
    assert.equal(b.x + b.width, 140);
    assert.ok(a.width >= 46 && a.width <= 47 && b.width >= 46 && b.width <= 47);
    assert.equal(plain.ink[71 * w + 80], 255);
    assert.equal(result.ink[71 * w + 80], size < 3 ? 0 : 255);
    assert.deepEqual(pixels, original);
  }
});
test('removing a fine trail keeps detached marks, loose ends and fine-only rows', () => {
  const { w, h, pixels } = boxes(1);
  const ink = Uint8Array.from({ length: w * h }, (_, i) => 255 - pixels[4 * i]);
  ink.fill(255, 52 * w + 75, 52 * w + 83);
  ink.fill(255, 57 * w + 10, 57 * w + 25);
  ink.fill(255, 120 * w + 21, 120 * w + 115);
  trimTrails({ ink, w, scale: 48 }, [
    { t: 51, b: 103 },
    { t: 110, b: 125 },
  ]);
  assert.equal(ink[71 * w + 80], 0);
  assert.equal(ink[52 * w + 79], 255);
  assert.equal(ink[57 * w + 16], 255);
  assert.equal(ink[120 * w + 58], 255);
});
test('recorded paired results account for regressions and score the full text', async () => {
  const single = JSON.parse(await readFile('results/rough.json'));
  for (const row of Object.values(single)) {
    assert.equal(row.base + row.gained - row.lost, row.rough);
    assert.ok(row.gained + row.lost <= row.retried && row.retried <= row.total);
  }
  const pages = JSON.parse(await readFile('results/rough-page.json'));
  for (const page of pages)
    for (const key of ['base', 'rough']) {
      const { lines, ...summary } = page[key];
      assert.deepEqual(measure(page.reference, lines), summary);
    }
});
