import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openModels, openSingle, table } from '../web/models.js';
import { loadLanguage } from '../web/language.js';
import { loadVision, rank } from '../web/vision.js';
import { normalize, photoMask } from '../web/image.js';

test('signed powers and zero codes', () => {
  assert.equal(table[790], Number(-8322696494570687377n) / 2 ** 63);
  assert.equal(table[321], 0.125);
  assert.ok(table.slice(322, 330).every((x) => x === 0));
  assert.ok(table.slice(640, 650).every((x) => x === 0));
});

for (const compact of [false, true, 'single'])
  test(
    'single-character drawing, simulated photo and context (compact=' + compact + ')',
    async () => {
      const models =
        compact === 'single' ? await openSingle(readFile) : await openModels(readFile, compact);
      const classify = await loadVision(models);
      const rerank = await loadLanguage(models);
      assert.equal(normalize(new Uint8Array(14400), 120, 120), null);
      const ink = new Uint8Array(14400),
        photo = new Uint8ClampedArray(14400 * 4);
      for (let i = 0; i < ink.length; i++) {
        const x = i % 120,
          y = Math.floor(i / 120);
        const on =
          (Math.abs(x - 59) <= 2 && y >= 15 && y < 92) ||
          ((Math.abs(x - 24) <= 2 || Math.abs(x - 95) <= 2) && y >= 43 && y < 99) ||
          (x >= 23 && x <= 96 && Math.abs(y - 92) <= 2);
        ink[i] = on ? 255 : 0;
        const v = on ? 28 : 246 - Math.round(x / 3);
        photo.set([v, v, v, 255], i * 4);
      }
      for (const mask of [ink, photoMask(photo, 120, 120)]) {
        const { big, small } = normalize(mask, 120, 120);
        const scores = classify(big, small);
        assert.equal(scores.length, 6541);
        assert.ok(scores.every(Number.isFinite));
        const top = rank(scores, models.profile);
        assert.equal(top.length, compact === 'single' ? 64 : 48);
        assert.equal(models.labels[top[0].id], '山');
        const predicted = rerank(top, '富士', 'に登る');
        assert.equal(models.labels[predicted[0].id], '山');
        assert.equal(predicted.length, top.length);
        assert.notEqual(predicted[0].score, top[0].score);
      }
    },
  );

test('the three demo results and README match the deployed models and evaluated inputs', async () => {
  const [html, readme, csv] = await Promise.all(
    ['index.html', 'README.md', 'results/compact_cv.csv'].map((name) => readFile(name, 'utf8')),
  );
  const files = ['power_ascii', 'fold5', 'hi_5', 'language', 'cloze', 'long'];
  const bytes = await Promise.all(
    files.map(async (name, i) => {
      const folder = i < 3 ? 'sdk/print/models/packed/single/' : 'models/packed/';
      return (await readFile(folder + name + '.kpc')).length;
    }),
  );
  const [header, ...rows] = csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(','));
  assert.equal(rows.length, 1820);
  assert.ok(rows.every((row) => row.length === header.length));
  const first = JSON.parse(await readFile('results/packed.json', 'utf8'));
  const previous = JSON.parse(await readFile('results/single.json', 'utf8'));
  const report = JSON.parse(await readFile('results/v4.json', 'utf8'));
  const scores = JSON.parse(await readFile('results/print/scores.json', 'utf8'));
  assert.deepEqual(previous.baseline, first.slim);
  assert.deepEqual(report.baseline, previous.slim);
  assert.equal(report.images, rows.length);
  assert.equal(report.classes, 6541);
  assert.equal(report.folds.length, 5);
  for (const [i, fold] of report.folds.entries()) {
    assert.equal(fold.fold, i);
    assert.equal(fold.images, 364);
    assert.equal(fold.baseline.correct + fold.gained - fold.lost, fold.slim.correct);
  }
  for (const [metric, value] of Object.entries(report.slim)) {
    assert.ok(value >= report.baseline[metric], metric);
    for (const key of ['slim', 'baseline'])
      assert.equal(
        report[key][metric],
        report.folds.reduce((s, r) => s + r[key][metric], 0),
      );
  }
  const truth = header.indexOf('truth');
  assert.ok(truth >= 0);
  for (const mode of ['image', 'joint', 'given']) {
    const col = header.indexOf(mode);
    assert.ok(col >= 0);
    const original = rows.filter((row) => row[truth] === row[col]).length;
    const field = mode === 'image' ? 'correct' : mode;
    if (mode !== 'joint') assert.equal(first.baseline[field], original);
    if (mode === 'joint') {
      // The nine-glyph NPZ experiment has no browser mode. Check its own report.
      const used = await Promise.all(
        files
          .slice(0, 5)
          .map(async (name) => (await readFile('models/compact/' + name + '.npz')).length),
      );
      const size = (used.reduce((sum, n) => sum + n, 0) / 1e6).toFixed(2) + ' MB';
      const rate = ((100 * original) / rows.length).toFixed(2) + '%';
      const doc = await readFile('docs/python.md', 'utf8');
      const score = original.toLocaleString('en-US') + ' / 1,820';
      assert.ok(
        doc
          .split('\n')
          .some((row) => row.includes(size) && row.includes(score) && row.includes(rate)),
      );
      assert.ok(!html.includes('data-mode="joint"') && !readme.includes(rate));
    }
  }

  const image = bytes.slice(0, 3).reduce((a, b) => a + b);
  const context = bytes.reduce((a, b) => a + b);
  assert.equal(image, 879857);
  assert.equal(context, 1421245);
  assert.equal(scores.omni.all.n, rows.length);
  const unchanged = ['omni', 'outside', 'fresh', 'extra', 'tomoe', 'dev', 'test', 'lef', 'kat144'];
  for (const name of unchanged) assert.equal(scores[name].all.changed_top5, 0, name);
  // Score the uploaded PNGs, not the separate, pre-normalized input set.
  const cards = [
    ['print', image, scores.png.all.new.top1, scores.png.all.n],
    ['image', image, scores.omni.all.new.top1, scores.omni.all.n],
    ['given', context, report.slim.given, report.images],
  ];
  const intro = readme.split('## 1文字認識の評価')[1].split('### 1文字版の使い方')[0];
  const format = (n) => n.toLocaleString('en-US');
  const examples = unchanged.reduce((sum, name) => sum + scores[name].all.n, 0);
  assert.ok(intro.includes(format(examples)));
  assert.equal(html.match(/data-mode="/g).length, cards.length);
  for (const [mode, total, correct, n] of cards) {
    const size = (total / 1e6).toFixed(2) + ' MB';
    const rate = ((100 * correct) / n).toFixed(2) + '%';
    const score = format(correct) + ' / ' + format(n);
    const block = html.split('data-mode="' + mode + '"')[1]?.split('</dd>')[0];
    assert.ok(
      block?.includes(size) && block.includes(rate) && block.includes(score),
      mode + ' on Pages',
    );
    assert.ok(
      intro
        .split('\n')
        .some((line) => line.includes(size) && line.includes(rate) && line.includes(score)),
      mode + ' in the README',
    );
  }
});

test('additional Wasm comparisons reconcile changes with gains and losses', async () => {
  const data = JSON.parse(await readFile('results/glyphs.json', 'utf8'));
  assert.deepEqual(Object.keys(data).sort(), [
    'BIZUDGothic',
    'KleeOne',
    'noto',
    'outside',
    'tomoe',
  ]);
  for (const { images, baseline, slim, changed, gained, lost } of Object.values(data)) {
    assert.equal(slim, baseline + gained - lost);
    assert.ok(slim >= baseline && slim <= images);
    assert.ok(changed >= gained + lost && changed <= images);
  }
});
