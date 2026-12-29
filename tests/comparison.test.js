import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { clean, measure, summarize } from '../benchmarks/score.mjs';

async function json(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

test('CER counts repeated lines, keeps punctuation and permits more than one error per character', () => {
  assert.equal(clean('Ａ か\u3099\n。'), 'Aが。');
  assert.deepEqual(measure(['𠮷'], ['𠮷', '𠮷', '𠮷']), { characters: 1, edits: 2 });
  assert.equal(measure(['今日は', '晴れ'], ['今日は晴れ']).edits, 0);
  assert.equal(measure(['明日'], ['今日。']).edits, 2);
});

test('all references and both unedited OCR outputs reproduce the comparison', async () => {
  const hashes = new Set(),
    texts = new Set();
  const readme = await readFile('README.md', 'utf8');
  for (const [report, specs] of [
    ['comparison', 'pages'],
    ['holdout', 'holdout'],
  ]) {
    const { summary, pages } = await json('results/ocr-' + report + '.json');
    const originals = await json('benchmarks/' + specs + '.json');
    assert.equal(originals.length, 3);
    assert.equal(pages.length, originals.length * 2);
    for (const { id, lines } of originals) {
      assert.equal(lines.length, 12);
      assert.ok(!texts.has(lines.join('')));
      texts.add(lines.join(''));
      for (const kind of ['pen', 'print']) {
        const page = pages.find((p) => p.kind === kind && p.id === id);
        assert.deepEqual(page.reference, lines);
        assert.match(page.sha256, /^[a-f0-9]{64}$/);
        assert.ok(!hashes.has(page.sha256));
        hashes.add(page.sha256);
        for (const key of ['kana', 'yomitoku', 'yomitokuBoxes']) {
          assert.ok(
            Array.isArray(page[key]) && page[key].every((line) => typeof line === 'string'),
          );
        }
      }
    }
    assert.deepEqual(summarize(pages), summary);
    for (const group of report === 'comparison' ? [summary.all] : Object.values(summary)) {
      for (const key of ['kana', 'yomitoku']) {
        const rate = ((100 * group[key]) / group.characters).toFixed(2);
        assert.ok(readme.includes(rate + '%（' + group[key] + '件）'));
      }
    }
    if (report === 'comparison') {
      const baseline = await json('results/ocr-baseline.json');
      assert.equal(baseline.pages.length, pages.length);
      const earlier = pages.map((page) => {
        const prev = baseline.pages.find((p) => p.sha256 === page.sha256);
        assert.equal(prev.id, page.id);
        assert.equal(prev.kind, page.kind);
        return { ...page, kana: prev.kana };
      });
      assert.equal(summarize(earlier).all.kana, 25);
      const sample = pages.find((p) => p.id === 'letter' && p.kind === 'pen');
      assert.deepEqual(sample.kana, sample.reference);
    } else {
      const exact = (k) => pages.filter((p) => measure(p.reference, p[k]).edits === 0).length;
      assert.equal(exact('kana'), 5);
      assert.equal(exact('yomitoku'), 5);
      assert.equal(summary.all.yomitokuBoxes, 1);
    }
  }
});

test('README contains both full-width gallery PNGs', async () => {
  const readme = await readFile('README.md', 'utf8');
  for (const id of ['letter', 'form']) {
    const path = 'docs/ocr-' + id + '.png';
    assert.ok(readme.includes('](' + path + ')'));
    const png = await readFile(path);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 1600);
  }
});

test('printed checks use distinct full pages and preserve pre-correction and fresh scores', async () => {
  const specs = await json('benchmarks/print-pages.json');
  const initial = await json('results/ocr-print-initial.json');
  const final = await json('results/ocr-print.json');
  assert.equal(specs.length, 6);
  assert.equal(initial.pages.length, 9);
  assert.equal(final.pages.length, 12);
  assert.equal(new Set(final.pages.map((p) => p.sha256)).size, 12);
  let old = 0,
    revised = 0,
    fresh = 0;
  for (const { id, lines, size } of specs) {
    for (const px of size ? [size] : [39, 35, 32]) {
      const p = final.pages.find((p) => p.id === id && p.size === px);
      assert.match(p.sha256, /^[a-f0-9]{64}$/);
      assert.deepEqual(measure(lines, p.kana), { characters: p.characters, edits: p.edits });
      const before = initial.pages.find((q) => q.sha256 === p.sha256);
      if (size) {
        assert.equal(before, undefined);
        fresh += p.characters;
      } else {
        assert.equal(before.id, p.id);
        assert.equal(before.size, p.size);
        assert.deepEqual(measure(lines, before.kana), {
          characters: p.characters,
          edits: before.edits,
        });
        old += before.edits;
        revised += p.characters;
      }
    }
  }
  assert.deepEqual([old, revised, fresh], [2, 1236, 436]);
  assert.ok(final.pages.every((p) => p.edits === 0));
});

test('printed browser regression uses 18 distinct page images and 2395 characters', async () => {
  const hashes = new Set();
  let n = 0;
  for (const path of ['results/ocr-print.json', 'results/ocr-print-comparison.json']) {
    const { pages } = await json(path);
    for (const { sha256, characters, edits, kana } of pages) {
      assert.equal(edits, 0);
      assert.equal(measure(kana, kana).characters, characters);
      assert.ok(!hashes.has(sha256));
      hashes.add(sha256);
      n += characters;
    }
  }
  assert.equal(hashes.size, 18);
  assert.equal(n, 2395);
});
