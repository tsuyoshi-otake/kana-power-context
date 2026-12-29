// Measure only model initialization. Read files ahead of time and use a
// fresh worker for each run so that neither format reuses decoder tables.
import { readFile } from 'node:fs/promises';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { openModels, openNPZ } from '../web/models.js';
import { loadVision } from '../web/vision.js';

if (isMainThread) {
  const times = { npz: [], kpc: [] };
  for (let n = 0; n < 7; n++) {
    for (const format of n % 2 ? ['kpc', 'npz'] : ['npz', 'kpc']) {
      const worker = new Worker(new URL(import.meta.url), { workerData: format });
      const ms = await new Promise((resolve, reject) => {
        worker.once('message', resolve);
        worker.once('error', reject);
      });
      times[format].push(ms);
      await worker.terminate();
    }
  }
  console.log(process.version, process.arch);
  for (const [format, runs] of Object.entries(times)) {
    console.log(format, 'median', runs.toSorted((a, b) => a - b)[3], 'ms', runs.join(' '));
  }
} else {
  const packed = workerData === 'kpc';
  const files = new Map();
  const read = async (name) => {
    if (!files.has(name)) throw new Error(name);
    return files.get(name);
  };
  const paths = [
    'web/conv.wasm',
    'data/KanjiDNN_v4_classes.json',
    packed ? 'web/packed.json' : 'web/compact.json',
    ...['power_ascii', 'fold5', 'hi_5'].map((n) =>
      packed ? 'models/packed/' + n + '.kpc' : 'models/compact/' + n + '.npz',
    ),
  ];
  for (const p of paths) files.set(p, await readFile(p));
  const start = performance.now();
  const models = await (packed ? openModels : openNPZ)(read, true);
  await loadVision(models);
  parentPort.postMessage(Math.round(performance.now() - start));
}
