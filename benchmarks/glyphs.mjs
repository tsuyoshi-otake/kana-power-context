// Same single-glyph Wasm code and preprocessed input for both releases.
// No script hint, page context, or use of the target label during inference.
import { readFile } from 'node:fs/promises';
import { openPrevious } from './previous.mjs';
import { openNPZ, openModels, openSingle } from '../web/models.js';
import { loadVision } from '../web/vision.js';
import assert from 'node:assert/strict';

const sets = { outside: 1000, tomoe: 3035, noto: 6540, KleeOne: 6540, BIZUDGothic: 6540 };
const args = process.argv.slice(2);
const single = args[0] === '--single';
if (single) {
  args.shift();
  sets.notoBold = 6540;
  sets.zenBold = 6534; // Six of the target characters have no glyph.
  sets.shippori = 6540;
  sets.bizMincho = 6540;
}
const reference = single ? await openPrevious() : await openNPZ(readFile, true);
const current = single ? await openSingle(readFile) : await openModels(readFile, true);
assert.deepEqual(reference.labels, current.labels);
const [before, after] = await Promise.all([loadVision(reference), loadVision(current)]);
const top = (z) => z.indexOf(Math.max(...z));
const evaluate = async (key) => {
  const [x, small, truth] = await Promise.all(
    ['x', 'small', 'json'].map((k) => readFile('cache/glyphs/' + key + '.' + k)),
  );
  const labels = JSON.parse(truth);
  const images = labels.length;
  assert.equal(images, sets[key]);
  assert.equal(x.length, images * 4096);
  assert.equal(small.length, images * 1024);
  let baseline = 0,
    slim = 0,
    gained = 0,
    lost = 0,
    changed = 0;
  for (let i = 0; i < images; i++) {
    const input = [x.subarray(i * 4096, (i + 1) * 4096), small.subarray(i * 1024, (i + 1) * 1024)];
    const a = top(before(...input)),
      b = top(after(...input)),
      y = labels[i];
    baseline += +(a === y);
    slim += +(b === y);
    changed += +(a !== b);
    gained += +(a !== y && b === y);
    lost += +(a === y && b !== y);
    if ((i + 1) % 1000 === 0) console.error(key, i + 1);
  }
  return { images, baseline, slim, changed, gained, lost };
};
const results = {};
for (const key of args.length ? args : Object.keys(sets)) {
  assert.ok(Object.hasOwn(sets, key));
  results[key] = await evaluate(key);
}
console.log(JSON.stringify(results, null, 2));
