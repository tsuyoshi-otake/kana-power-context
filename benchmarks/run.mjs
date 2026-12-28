import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { segment } from '../ocr/layout.js';
import { detectTables } from '../ocr/grid.js';
import { createReader } from '../ocr/reader.js';
import { summarize } from './score.mjs';

const folder = 'cache/comparison/';
const specs = JSON.parse(
  await readFile(
    process.argv.includes('--holdout') ? 'benchmarks/holdout.json' : 'benchmarks/pages.json',
    'utf8',
  ),
);
const reader = process.argv.includes('--score-only') ? null : await createReader(readFile);
const samples = [];
for (const kind of ['pen', 'print'])
  for (const { id, lines } of specs) {
    const name = id + '-' + kind,
      file = folder + name;
    const raw = await readFile(file + '.rgba');
    const sha256 = createHash('sha256').update(raw).digest('hex');
    if (!reader) {
      const cached = JSON.parse(await readFile(file + '.kana.json', 'utf8'));
      assert.equal(cached.sha256, sha256, 'Stale Kana Power Context result');
      samples.push({ id, kind, sha256, reference: lines, kana: cached.lines });
      continue;
    }
    const rgba = new Uint8ClampedArray(raw);
    assert.equal(rgba.length, 800 * 1132 * 4);
    assert.equal(detectTables(rgba, 800, 1132), null, 'Unexpected table in ' + name);
    const page = segment(rgba, 800, 1132);
    const kana = page.lines.map((row) =>
      reader(page, row)
        .map((c) => c.choices[0])
        .join(''),
    );
    await writeFile(file + '.kana.json', JSON.stringify({ sha256, lines: kana }));
    samples.push({ id, kind, sha256, reference: lines, kana });
    console.error(name, 'read');
  }
if (!process.argv.includes('--kana-only')) {
  for (const p of samples) {
    const other = JSON.parse(await readFile(folder + p.id + '-' + p.kind + '.yomi.json', 'utf8'));
    assert.equal(other.sha256, p.sha256, 'Both engines must receive identical RGBA bytes');
    p.yomitoku = other.lines;
    p.yomitokuBoxes = other.boxes;
  }
  console.log(JSON.stringify({ summary: summarize(samples), pages: samples }, null, 2));
}
