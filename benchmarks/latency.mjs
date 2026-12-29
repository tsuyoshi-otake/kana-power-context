// Warm single-character inference. Excludes disk, model setup, image cropping,
// and UI. Include the stroke correction and ranking that run in the worker.
import { readFile } from 'node:fs/promises';
import { openPrevious } from './previous.mjs';
import { openSingle } from '../web/models.js';
import { loadVision, rank } from '../web/vision.js';

const inputs = [];
for (const name of ['outside', 'tomoe', 'noto', 'notoBold']) {
  const path = 'cache/glyphs/' + name;
  const x = await readFile(path + '.x'),
    small = await readFile(path + '.small');
  for (let i = 0; i < 8; i++) {
    const j = Math.floor(((i + 0.5) / 8) * (x.length / 4096));
    inputs.push([x.subarray(j * 4096, (j + 1) * 4096), small.subarray(j * 1024, (j + 1) * 1024)]);
  }
}

const readers = [
  { name: 'v0.3.0', predict: await loadVision(await openPrevious()), times: [] },
  {
    name: 'v0.4.0',
    profile: 'single-v2',
    predict: await loadVision(await openSingle(readFile)),
    times: [],
  },
];
for (let trial = 0; trial <= 8; trial++) {
  for (const reader of readers) {
    const t = performance.now();
    for (const [x, small] of inputs) rank(reader.predict(x, small), reader.profile);
    if (trial) reader.times.push((performance.now() - t) / inputs.length);
  }
  readers.reverse();
}
console.log(process.version, process.arch, inputs.length, 'images per batch');
for (const { name, times } of readers.reverse()) {
  const sorted = times.toSorted((a, b) => a - b);
  console.log(
    name,
    'median ms/image',
    ((sorted[3] + sorted[4]) / 2).toFixed(2),
    'batches',
    times.map((v) => v.toFixed(2)).join(' '),
  );
}
