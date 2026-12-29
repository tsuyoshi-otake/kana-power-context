// Reproducible handwriting stress test. No expected label is used to transform or read an image.
import { readFile } from 'node:fs/promises';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { openSingle } from '../web/models.js';
import { loadVision } from '../web/vision.js';
import { normalize, roughScores } from '../web/image.js';

// Simulate changing pen direction, compression and irregular local motion.
// Use the same raster for the two readers. This is not a corpus of real cursive.
export function distort(big, i) {
  let seed = (0x19d1b3f ^ Math.imul(i + 1, 0x9e3779b9)) >>> 0;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  const angle = (rand() - 0.5) * 0.68,
    lean = (rand() - 0.5) * 0.8,
    scale = 0.7 + rand() * 0.48,
    wiggle = 0.65 + rand() * 1.6,
    phase = rand() * Math.PI * 2;
  const n = 96,
    ink = new Uint8Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x - 47.5,
        v = y - 47.5;
      const sx =
        31.5 + u / scale + (angle + lean) * v + wiggle * Math.sin(phase + v * 0.16 + u * 0.043);
      const sy = 31.5 + v - angle * u + wiggle * 0.75 * Math.cos(phase + u * 0.21 - v * 0.053);
      const col = Math.floor(sx),
        row = Math.floor(sy);
      if (col < 0 || col >= 63 || row < 0 || row >= 63) continue;
      const dx = sx - col,
        dy = sy - row,
        p = row * 64 + col;
      const val =
        (1 - dy) * ((1 - dx) * big[p] + dx * big[p + 1]) +
        dy * ((1 - dx) * big[p + 64] + dx * big[p + 65]);
      if (val >= 105) ink[y * n + x] = 255;
    }
  return normalize(ink, n, n);
}
const winner = (scores) => scores.indexOf(Math.max(...scores));

async function measure(shard, count) {
  const vision = await loadVision(await openSingle(readFile));
  const results = {};
  for (const name of ['outside', 'tomoe']) {
    const load = (ext) => readFile('cache/glyphs/' + name + '.' + ext);
    const raw = await load('x'),
      low = await load('small'),
      labels = JSON.parse(await load('json'));
    if (
      labels.length !== (name === 'outside' ? 1000 : 3035) ||
      raw.length !== labels.length * 4096 ||
      low.length !== labels.length * 1024
    )
      throw Error('Check cache/glyphs/' + name);
    // Development used 0..3 in each group of 20 and Tomoe indices divisible by 30.
    const indices = labels
      .map((_, i) => i)
      .filter((i) => (name === 'outside' ? i % 20 >= 4 : i % 10 === 1));
    for (const kind of ['original', 'distorted']) {
      const row = (results[name + '-' + kind] = {
        total: 0,
        base: 0,
        rough: 0,
        gained: 0,
        lost: 0,
        retried: 0,
      });
      for (let j = shard; j < indices.length; j += count) {
        const i = indices[j],
          src = raw.subarray(i * 4096, (i + 1) * 4096);
        const { big, small } =
          kind === 'original'
            ? { big: src, small: low.subarray(i * 1024, (i + 1) * 1024) }
            : distort(src, i);
        const first = vision(big, small),
          second = roughScores(vision, big, first);
        const a = winner(first) === labels[i],
          b = winner(second) === labels[i];
        row.total++;
        row.base += a;
        row.rough += b;
        row.gained += !a && b;
        row.lost += a && !b;
        row.retried += first !== second;
      }
    }
  }
  return results;
}
if (isMainThread) {
  const count = Number(process.argv[2] ?? 4);
  if (!Number.isInteger(count) || count < 1 || count > 16) throw Error('Expected 1–16 workers');
  const parts = await Promise.all(
    Array.from(
      { length: count },
      (_, shard) =>
        new Promise((resolve, reject) => {
          const w = new Worker(new URL(import.meta.url), { workerData: [shard, count] });
          w.once('message', resolve);
          w.once('error', reject);
        }),
    ),
  );
  const [totals, ...rest] = parts;
  for (const part of rest)
    for (const [name, row] of Object.entries(part))
      for (const [key, val] of Object.entries(row)) totals[name][key] += val;
  console.log(JSON.stringify(totals, null, 2));
} else parentPort.postMessage(await measure(...workerData));
