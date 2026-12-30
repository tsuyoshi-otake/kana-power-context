import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { propose, horizontal } from '../ocr/pen-graph.js';
import { path, pathScore } from '../ocr/pen-decode.js';
import { powerBlocks } from '../ocr/pen-weights.js';
import { statistics } from '../ocr/pen-features.js';
import { upright } from '../ocr/pen-adapt.js';
import { loadReview } from '../sdk/hand/pen.js';

test('a whole glyph may win or lose against the two fragments consuming the same ink', () => {
  const arc = (from, to, c, score) => ({ from, to, list: [{ c, score }] });
  const graph = {
    nodes: 4,
    edges: [arc(0, 1, '木', 3), arc(0, 2, '林', 4), arc(1, 2, '木', 2), arc(2, 3, '道', 1)],
  };
  const read = () =>
    path(graph)
      .map((e) => e.list[0].c)
      .join('');
  assert.equal(read(), '木木道');
  graph.edges[1].list[0].score = 6;
  assert.equal(read(), '林道');
  graph.edges.pop();
  assert.equal(path(graph), null);
});

test('joint decoding agrees with exhaustive search including skips and negative scores', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const edges = [];
    for (let j = 1; j <= 7; j++)
      for (let i = Math.max(0, j - 3); i < j; i++)
        edges.push({
          from: i,
          to: j,
          list: [{ c: i % 3 ? 'あ' : '', score: Math.sin(seed * 3 + i * 7 + j * 11) }],
        });
    const best = (i) =>
      i === 7
        ? 0
        : Math.max(...edges.filter((e) => e.from === i).map((e) => e.list[0].score + best(e.to)));
    const chosen = path({ nodes: 8, edges });
    assert.ok(Math.abs(best(0) - chosen.reduce((s, e) => s + e.list[0].score, 0)) < 1e-9);
    assert.ok(chosen.every((e, i) => e.from === (chosen[i - 1]?.to ?? 0)));
  }
});

test('an internal cut and a merged region remain alternatives until scoring', () => {
  const ink = new Uint8Array(20 * 10).fill(1);
  for (let y = 0; y < 10; y++) ink[20 * y + 10] = 0;
  const line = { ink, w: 20, h: 10, vertical: false };
  const box = (x, width) => ({ x, width, y: 0, height: 10 });
  const joined = [box(0, 20)],
    parts = [box(0, 10), box(11, 9)];
  const peaks = [5, 15].map((mid) => ({ mid, width: 9, strength: 1 }));
  for (const g of [
    propose(line, joined, [], [], [], peaks, []),
    propose(line, parts, [], [], [], [{ mid: 10, width: 20, strength: 1 }], []),
  ]) {
    const last = g.nodes - 1;
    assert.ok(g.edges.some((e) => e.from === 0 && e.to === last));
    assert.ok(
      g.edges.some(
        (e) =>
          e.from === 0 &&
          e.to > 0 &&
          e.to < last &&
          g.edges.some((f) => f.from === e.to && f.to === last),
      ),
    );
  }
  assert.equal(propose(line, [], [], [], [], [], []), undefined);
});

test('vertical lines keep upright asymmetrical glyphs and invert the coordinate exchange', () => {
  const line = { w: 10, h: 16, vertical: true, ink: new Uint8Array(160) };
  const cells = [
    { x: 1, y: 0, width: 7, height: 8 },
    { x: 0, y: 8, width: 8, height: 7 },
  ];
  line.ink[2 * 10 + 1] = 1;
  line.ink[2 * 10 + 2] = 1;
  line.ink[9 * 10 + 7] = 1;
  const { sheet, tiles } = upright(line, cells);
  assert.ok(tiles[0].mid < tiles[1].mid);
  for (const [i, b] of cells.entries()) {
    assert.deepEqual(horizontal(horizontal(b, true), true), b);
    for (let x = 0; x < b.width; x++)
      for (let y = 0; y < b.height; y++) {
        assert.equal(
          sheet.ink[(tiles[i].y + y) * sheet.w + tiles[i].x + x],
          line.ink[(b.y + y) * line.w + b.x + x],
        );
      }
  }
});

test('all five path networks match independent NumPy reconstruction on a signed power codebook', async () => {
  const hashes = JSON.parse(await readFile('models/pen/manifest.json'));
  const scores = [1.98165393, 2.54090333, 2.56746650, 3.15101528, 2.37602973];
  assert.equal(new Set(hashes).size, 5);
  for (const [i, hash] of hashes.entries()) {
    const data = await readFile('models/pen/w' + i + '.bin');
    assert.equal(createHash('sha256').update(data).digest('hex'), hash);
    assert.equal(data.toString('ascii', 0, 4), 'JPL1');
    const offset = 12 + data.readUInt32LE(4) + data.readUInt32LE(8);
    const scorer = pathScore(data.subarray(offset));
    assert.ok(
      Math.abs(scorer(Float32Array.from({ length: 152 }, (_, j) => (j % 29) / 48)) - scores[i]) <
        1e-5,
    );
    assert.throws(() => pathScore(data.subarray(offset, -1)), /Truncated/);
    assert.throws(() => pathScore(data.subarray(offset - 1)), /Trailing/);
  }
});

test('damaged model fails before fetching the base network', async () => {
  const data = await readFile('models/pen/w0.bin');
  const hash = createHash('sha256').update(data).digest('hex');
  const tuning = await readFile('models/pen/tune0.bin');
  const tuneHash = createHash('sha256').update(tuning).digest('hex');
  const noRead = () => assert.fail('Base model read too early');
  await assert.rejects(loadReview(noRead, data, hash, null, null, tuning, ''), /Invalid update/);
  data[12] ^= 1;
  await assert.rejects(
    loadReview(noRead, data, hash, null, null, tuning, tuneHash),
    /Invalid handwriting model/,
  );
  assert.throws(() => statistics(new Uint8Array(4)), /Bad pen/);
});

test('overflow is part of the decoder, including all-zero columns', () => {
  // Construct one codebook entry, one bank, 10 rows, one input.
  for (const seed of [32, 43, 64, 255]) {
    const payload = Buffer.alloc(1 + 21 * 4);
    payload[0] = seed;
    for (let k = 0; k < 11; k++) payload.writeFloatLE(1, 1 + 4 * k);
    const blocks = powerBlocks(payload);
    const weights = blocks.layer(10, 1, 1).w;
    blocks.end();
    for (let j = 0; j < 10; j++) {
      const expected = Number(BigInt.asIntN(64, BigInt(seed) ** BigInt(11 + j))) / 2 ** 63;
      assert.equal(weights[j], Math.fround(expected));
    }
  }
});
