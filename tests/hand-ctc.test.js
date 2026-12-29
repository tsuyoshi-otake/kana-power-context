import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { config } from '../ocr/hand-ctc-config.js';
import { openCTC } from '../ocr/hand-ctc-net.js';
import { emissions, lineInput } from '../ocr/hand-ctc.js';
import { peaks, fuse } from '../ocr/hand-consensus.js';
import { normalizedPaper } from '../ocr/hand-restore.js';
import { jointReader, keepRows, plausibleSize, preferMask } from '../ocr/hand-japanese.js';
import { createHandwritingReader } from '../ocr/hand-page.js';

test('CTC and ink predictions agree with the PyTorch exported, reconstructed weights', async () => {
  const net = await openCTC(readFile);
  const x = Float32Array.from({ length: 32 * 64 }, (_, i) => ((i * 13) % 31) / 30);
  const input = x.slice();
  const y = net.sequence(x, 64);
  assert.equal(y.length, 16 * 384);
  const expected = [
    8.678424, 9.219376, -16.950069, -13.947742, -16.938261, -36.273911, -20.721357, -0.051513,
    0.913324,
  ];
  for (const [i, k] of [0, 1, 5, 11, 157, 244, 358, 382, 383].entries())
    assert.ok(Math.abs(y[7 * 384 + k] - expected[i]) < 0.0003);
  const mask = net.recover(x, 64, 32);
  for (const [i, v] of [
    -7.326187, -7.408878, -7.088147, -6.924738, -6.971615, -7.063189, -6.74526, -7.145322,
  ].entries())
    assert.ok(Math.abs(mask[12 * 64 + 17 + i] - v) < 0.0003);
  assert.deepEqual(x, input);
  assert.throws(() => net.recover(x, 64, 33), RangeError);
  assert.throws(() => net.sequence(x, 67), RangeError);
  // A border of twenty pixels supplies the entire receptive field. Compare
  // an odd-width sheet across a tile seam with a crop on the same 4px grid.
  const w = 837,
    h = 53;
  const page = Float32Array.from({ length: w * h }, (_, i) => Math.sin(i * 0.91));
  const region = Float32Array.from(
    { length: 81 * h },
    (_, i) => page[Math.floor(i / 81) * w + 756 + (i % 81)],
  );
  const large = net.recover(page, w, h),
    small = net.recover(region, 81, h);
  for (let j = 0; j < h; j++)
    for (let i = 24; i < 81; i++)
      assert.ok(Math.abs(large[j * w + 756 + i] - small[j * 81 + i]) < 0.0001);
  assert.deepEqual(net.sequence(x, 64), y);
});

test('reject a wrong model before execution', async () => {
  await assert.rejects(
    openCTC((p) =>
      p.endsWith('hand-ctc.bin') ? Promise.resolve(new Uint8Array(10)) : readFile(p),
    ),
    /Invalid weights for hand-ctc/,
  );
});

test('CTC merges repeats, keeps the stronger centre, and respects blanks between repeated digits', () => {
  const { alphabet } = config,
    n = alphabet.length;
  const x = new Float32Array((n + 2) * 5);
  for (const [i, c] of [...'55_5が'].entries()) {
    const start = (n + 2) * i;
    x[start + alphabet.indexOf(c)] = 10 + i;
    x[start + n + 1] = 0.5;
  }
  const out = emissions(x, { pad: 0, side: 20, step: 1 });
  assert.deepEqual(
    out.map((q) => [q.c, q.mid, q.width]),
    [
      ['5', 6, 12],
      ['5', 14, 12],
      ['が', 18, 12],
    ],
  );
  assert.equal(lineInput({ vertical: true }, []), null);
  assert.equal(lineInput({ vertical: false, w: 3200, h: 12 }, [{ height: 8 }]), null);
});

const signal = (c, mid) => ({
  c,
  mid,
  width: 7,
  side: 16,
  prob: 0.99,
  margin: 10,
  ranks: [
    { c, v: 0 },
    { c: '□', v: -4 },
  ],
});
test('two scales must agree before one box can be split, split boxes enclose ink', () => {
  const labels = [signal('5', 4), signal('5', 13)];
  const line = { w: 18, h: 15, ink: new Uint8Array(270) };
  for (let y = 3; y < 12; y++)
    for (let x = 0; x < 18; x++) if (x % 9 > 0 && x % 9 < 8) line.ink[y * 18 + x] = 255;
  const cells = [{ x: 0, y: 0, width: 18, height: 15, confidence: 0.25, choices: ['外'] }];
  assert.deepEqual(peaks([labels]), []);
  assert.equal(fuse(line, cells, peaks([labels])), cells);
  const out = fuse(line, cells, peaks([labels, labels, labels]));
  assert.deepEqual(
    out.map((b) => [b.x, b.y, b.width, b.height, b.choices[0]]),
    [
      [1, 3, 7, 9, '5'],
      [10, 3, 7, 9, '5'],
    ],
  );
  assert.ok(out.every((b) => !b.choices.includes('□')));
  assert.equal(cells[0].choices[0], '外');
});

test('both neighboring digits support a zero, ambiguous hiragana in prose are protected', () => {
  const make = (s) =>
    Array.from(s, (c, i) => ({
      x: i * 9,
      y: 0,
      width: 7,
      height: 15,
      confidence: 0.48,
      choices: [c],
    }));
  for (const [input, expected] of [
    ['1の3', '103'],
    ['あのこ', 'あのこ'],
  ]) {
    const frame = [signal('0', 12.5)];
    const out = fuse({}, make(input), peaks([frame, frame, frame]));
    assert.equal(out.map((b) => b.choices[0]).join(''), expected);
  }
});

test('keep weak pages intact and reject a very short but crisp restored fragment', () => {
  assert.equal(plausibleSize(119, 10), false);
  assert.equal(plausibleSize(48, 170), false);
  assert.equal(plausibleSize(120, 110), true);
  assert.equal(preferMask(0.42, 0.43), false);
  assert.equal(preferMask(0.42, 0.58), true);
  assert.equal(preferMask(0.75, 0.94), false);
  const rows = [0.25, 0.33, 0.29].map((support) => ({ support }));
  assert.deepEqual(keepRows(rows), rows);
  assert.deepEqual(keepRows([rows[1]]), [rows[1]]);
  assert.deepEqual(keepRows([{ support: 1.7 }, ...rows, { support: 1.6 }]), [
    { support: 1.7 },
    { support: 1.6 },
  ]);
});

function raster(f) {
  return Uint8ClampedArray.from({ length: 55 * 61 * 4 }, (_, i) =>
    i % 4 === 3 ? 255 : f((Math.floor(i / 4) * 31) % 84),
  );
}
test('opaque affine brightness changes without clipping preserve normalized ink', () => {
  const ref = normalizedPaper(
    raster((x) => x),
    55,
    61,
  );
  assert.ok(ref);
  for (const f of [(x) => 255 - x, (x) => 2 * x + 23, (x) => 255 - 3 * x]) {
    assert.deepEqual(normalizedPaper(raster(f), 55, 61), ref);
  }
  assert.equal(
    normalizedPaper(
      raster(() => 12),
      55,
      61,
    ),
    null,
  );
});

test('a blank page reaches the experimental interface without running the networks', async () => {
  const fail = () => assert.fail('unexpected inference');
  const recognize = await createHandwritingReader(
    readFile,
    jointReader({ sequence: fail, recover: fail }),
  );
  const page = recognize(
    raster(() => 255),
    55,
    61,
  );
  assert.equal(page.text, '');
  assert.deepEqual(page.lines, []);
});

test('reported results account for every page and every edit', async () => {
  const load = async (path) =>
    JSON.parse(await readFile('benchmarks/jawildtext/' + path + '.json'));
  const before = await load('refinement');
  const {
    scores,
    diagnostics: d,
    by_writer: writers,
    positions: p,
    line_regions: regions,
  } = await load('ctc');
  const { better, same, worse } = d.pairwise;
  const { insert, replace, delete: omitted } = d.operations;
  assert.equal(d.text_hashes[0], before.diagnostics.text_hashes[1]);
  assert.equal(better + same + worse, 1065);
  assert.equal(writers.better + writers.worse + writers.same, d.all_writers);
  assert.equal(writers.writers, d.all_writers);
  assert.equal(scores.all.edits, insert + replace + omitted);
  assert.equal(scores.all.score, p.score);
  assert.equal(scores.horizontal.pages + scores.vertical.pages, 1065);
  assert.ok(scores.all.score > before.scores.all.score);
  assert.ok(regions.overlap['0.5'].f1 > before.line_regions.overlap['0.5'].f1);
});
