import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { segment, originalBox } from '../ocr/layout.js';
import { createReader } from '../ocr/reader.js';
import { decodeLine } from '../ocr/sequence.js';

function paper(slope = 0, pitch = 116) {
  const w = 630,
    h = 891;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = y - Math.round((x - w / 2) * slope);
      const col = (x - 72) % 95,
        row = (v - 110) % pitch;
      const spot = x >= 72 && x < 72 + 5 * 95 && v >= 110 && v < 110 + 4 * pitch;
      const on =
        spot &&
        ((Math.abs(col - 36) <= 2 && row >= 6 && row < 66) ||
          ((Math.abs(col - 8) <= 2 || Math.abs(col - 64) <= 2) && row >= 24 && row < 71) ||
          (col >= 8 && col <= 64 && Math.abs(row - 66) <= 2));
      // Smooth shadow, plus one isolated pixel outside the text.
      const value = on || (x === 22 && y === 38) ? 25 : 246 - Math.floor(x / 9);
      data.fill(value, (y * w + x) * 4, (y * w + x) * 4 + 3);
    }
  return [data, w, h];
}

test('A4 layout preserves line order under skew, shadow and inversion', () => {
  for (const tilt of [0, 0.06, -0.08]) {
    const [pixels, w, h] = paper(tilt);
    const page = segment(pixels, w, h);
    assert.equal(page.count, 20);
    assert.deepEqual(
      page.lines.map((row) => row.length),
      [5, 5, 5, 5],
    );
    assert.ok(Math.abs(tilt - page.slope) < 0.006);
    for (const [i, row] of page.lines.entries())
      for (const [j, box] of row.entries()) {
        const { x, y, width, height } = originalBox(page, box);
        assert.ok(x <= 72 + 95 * j + 8 && x + width >= 72 + 95 * j + 64);
        assert.ok(y <= 116 * i + 126 + (x - w / 2) * tilt && height >= 64);
      }
    const inv = segment(
      pixels.map((v, i) => (i % 4 === 3 ? v : 255 - v)),
      w,
      h,
    );
    assert.deepEqual(inv.lines, page.lines);
    assert.deepEqual(inv.ink, page.ink);
  }
});
test('empty paper and long notebook rules are not characters', () => {
  const w = 256,
    h = 362,
    d = new Uint8ClampedArray(w * h * 4).fill(255);
  assert.deepEqual(segment(d, w, h).lines, []);
  for (let y = 30; y < h; y += 40)
    for (let x = 10; x < w - 10; x++) d.fill(50, 4 * (y * w + x), 4 * (y * w + x) + 3);
  assert.deepEqual(segment(d, w, h).lines, []);
});
test('a full stop directly under an overhanging stroke remains separate', () => {
  const [d, w, h] = paper();
  const end = 72 + 4 * 95 + 64;
  // Extend the upper part of the last glyph, but leave a white gap below.
  for (let y = 110; y < 192; y++)
    for (let x = end; x < end + 32; x++) {
      const r = Math.hypot(x - end - 15, y - 171);
      if ((r > 6 && r < 10) || (x < end + 10 && Math.abs(y - 137) < 2))
        d.fill(20, 4 * (y * w + x), 4 * (y * w + x) + 3);
    }
  const { lines } = segment(d, w, h);
  assert.equal(lines[0].length, 6);
  assert.equal(lines[0].at(-1).mark, '。');
});

test('compact page reader loads five model files and preserves signed-power predictions', async () => {
  const paths = new Set();
  const read = await createReader(async (path) => {
    paths.add(path);
    return readFile(path);
  });
  const files = [...paths].filter((p) => p.endsWith('.kpc'));
  assert.equal(files.length, 5);
  assert.ok(files.every((p) => p.startsWith('models/packed/')));
  const bytes = await Promise.all(files.map(async (f) => (await readFile(f)).length));
  assert.equal(
    bytes.reduce((n, b) => n + b, 0),
    1888618,
  );
  const html = await readFile('a4.html', 'utf8');
  const size = (bytes.reduce((n, b) => n + b, 0) / 1e6).toFixed(2);
  assert.ok(html.includes('日本語モデル <strong>' + size + ' MB</strong>'));
  const page = segment(...paper(0.05));
  const results = read(page, page.lines[0].slice(0, 3));
  assert.equal(results.map((x) => x.plain).join(''), '山山山');
  assert.equal(results.map((x) => x.choices[0]).join(''), '山山山');
});

test('line decoding agrees with exhaustive path search including singleton cells', () => {
  const model = {
    prior: [0.2, 0.22, 0.27, 0.31],
    conditional: (a, b, c) => -((17 * a + 7 * b + c * 9 + a * b * c) % 19) / 3.1,
    boost: (ctx, ids) => ids.map((i) => -Math.abs(i - ((ctx[1] + ctx[2]) % 4))),
    unknown: 4,
  };
  const data = [[0, 1], [2, 3, 1], [1], [0, 1, 2], [1, 0], [2, 0, 1]];
  for (let length = 2; length <= data.length; length++) {
    const rows = data
      .slice(0, length)
      .map((r, i) => r.map((id, j) => ({ id, score: (i - j) * 0.37 + id * 0.013 })));
    const paths = rows.reduce((ps, row) => ps.flatMap((p) => row.map((x) => p.concat(x))), [[]]);
    const score = (path) =>
      path.reduce((total, { id, score }, i) => {
        const u = score - 0.32 * Math.log(model.prior[id]);
        const lm =
          i === 0
            ? Math.log(model.prior[id])
            : model.conditional(path[i - 2]?.id ?? 4, path[i - 1].id, id);
        return total + u + 0.4 * lm;
      }, 0);
    const best = paths.slice().sort((a, b) => score(b) - score(a))[0];
    const ranked = decodeLine(rows, model);
    for (let i = 0; i < length; i++)
      for (const item of ranked[i]) {
        const max = Math.max(...paths.filter((p) => p[i].id === item.id).map(score));
        const ctx = [-2, -1, 1, 2].map((d) => best[i + d]?.id ?? 4);
        assert.ok(Math.abs(item.score - max - 0.5 * model.boost(ctx, [item.id])[0]) < 1e-9);
      }
  }
});

test('Single-character recognition is the default and the A4 CER matches the saved predictions', async () => {
  const [page, one, readme, raw] = await Promise.all(
    ['a4.html', 'index.html', 'README.md', 'results/page_eval.json'].map((p) =>
      readFile(p, 'utf8'),
    ),
  );
  assert.match(page, /src="ocr\/app\.js(?:\?v=\d+)?"/);
  assert.match(page, /href="\.\/">1文字認識/);
  assert.match(one, /href="a4\.html">A4全文OCR/);
  assert.match(one, /src="web\/app\.js/);
  assert.ok((await readFile('web/legacy.js', 'utf8')).includes('a4.html#write'));
  const data = JSON.parse(raw);
  const truth = Array.from(data.lines.join(''));
  assert.equal(truth.length, data.characters);
  assert.equal(data.pages.length, 3);
  for (const key of ['plain', 'context']) {
    let edits = 0;
    for (const page of data.pages) {
      assert.equal(page.detectedLines, data.lines.length);
      // Independent full edit-distance matrix checks the compact evaluator.
      const actual = Array.from(page[key].output.join(''));
      assert.equal(page.detectedCharacters, actual.length);
      const d = Array.from({ length: truth.length + 1 }, (_, i) =>
        Array.from({ length: actual.length + 1 }, (_, j) => i + j),
      );
      for (let i = 1; i <= truth.length; i++)
        for (let j = 1; j <= actual.length; j++)
          d[i][j] = Math.min(
            d[i - 1][j] + 1,
            d[i][j - 1] + 1,
            d[i - 1][j - 1] + Number(truth[i - 1] !== actual[j - 1]),
          );
      assert.equal(d.at(-1).at(-1), page[key].edits);
      edits += page[key].edits;
    }
    const rate = ((100 * edits) / (data.pages.length * truth.length)).toFixed(2) + '%';
    assert.ok(
      readme.split('## A4全文OCRと帳票')[1].split('## Webアプリに組み込む')[0].includes(rate),
    );
    if (key === 'context') assert.ok(page.includes(rate));
  }
});

test('closely spaced rows do not collapse even when a thin stroke reaches across the gap', () => {
  for (const pitch of [70, 72, 76]) {
    const [pixels, w, h] = paper(0, pitch);
    for (let y = 175; y <= 116 + pitch; y++)
      for (let x = 106; x < 109; x++) pixels.fill(25, 4 * (y * w + x), 4 * (y * w + x) + 3);
    const page = segment(pixels, w, h, { deskew: false });
    assert.deepEqual(
      page.lines.map((row) => row.length),
      [5, 5, 5, 5],
    );
    for (const row of page.lines) for (const box of row) assert.ok(box.height < pitch + 8);
  }
});
