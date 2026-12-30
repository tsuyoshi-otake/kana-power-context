// Only measure engine selection. No reference transcripts enter this script.
import assert from 'node:assert/strict';
import { readFileSync as read } from 'node:fs';
import { createHash } from 'node:crypto';
import { routePage } from '../../unified/route.js';
import { detectTables } from '../../ocr/grid.js';

const json = (p) => JSON.parse(read(p));
const sha = (data) => createHash('sha256').update(data).digest('hex');
const { KANA_LETTERS, KANA_MEMOS, KANA_CACHE = 'cache' } = process.env;
assert.ok(KANA_LETTERS && KANA_MEMOS, 'Set KANA_LETTERS and KANA_MEMOS');

function* inputs() {
  for (const [source, root] of [['letters', KANA_LETTERS], ['office', KANA_MEMOS]]) {
    const { rows } = json(root + '/manifest.json');
    assert.equal(rows.length, source === 'letters' ? 16 : 57);
    for (const { id, shape: [w, h], input_sha256 } of rows) {
      const grey = read(root + '/input/' + id + '.gray');
      assert.equal(grey.length, w * h);
      assert.equal(sha(grey), input_sha256);
      const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
      for (let i = 0; i < grey.length; i++) rgba[4*i] = rgba[4*i+1] = rgba[4*i+2] = grey[i];
      yield { source, id, rgba, w, h, expected: 'hand' };
    }
  }
  for (const group of ['print-comparison', 'print']) {
    for (const { id, size, sha256 } of json('results/ocr-' + group + '.json').pages) {
      const path = group === 'print' ? 'print/' + id + '-' + size : 'comparison/' + id + '-print';
      const rgba = read(KANA_CACHE + '/' + path + '.rgba');
      assert.equal(sha(rgba), sha256);
      yield { source: 'print', id: id + '-' + size, rgba, w: 800, h: 1132, expected: 'text' };
    }
  }
}

const pages = [];
for (const { source, id, rgba, w, h, expected } of inputs()) {
  const hash = sha(rgba);
  const engine = detectTables(rgba, w, h) ? 'form' : routePage(rgba, w, h);
  assert.equal(sha(rgba), hash);
  pages.push({ source, id, expected, engine });
}
assert.equal(pages.length, 91);
const matches = pages.filter((p) => p.expected === p.engine).length;
console.log(JSON.stringify({ total: pages.length, matches, pages }, null, 2));
