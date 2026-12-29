// Generate training inputs from the same page reader and projections as the SDK.
// No ground-truth regions are passed to the page detector or character lattice.
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { createHandwritingReader, pageBox } from '../ocr/hand-page.js';
import { jointReader } from '../ocr/hand-japanese.js';
import { openCTC } from '../ocr/hand-ctc-net.js';
import { lineInput } from '../ocr/hand-ctc.js';
import { powerBlocks } from '../ocr/pen-weights.js';
import { statistics } from '../ocr/pen-features.js';
import { evidence } from '../ocr/pen-adapt.js';
import { alternatives } from '../ocr/pen-graph.js';
import { samples } from './pen_samples.mjs';

const [mode, f = '0', start = '0', end = '1065'] = process.argv.slice(2);
if (
  !['raster', 'samples', 'oracle'].includes(mode) ||
  !/^[0-4]$/.test(f) ||
  !Number.isInteger(+start) ||
  !Number.isInteger(+end) ||
  +start < 0 ||
  +start >= +end ||
  +end > 1065
)
  throw Error('node src/pen_prepare.mjs <raster|samples|oracle> [fold] [from] [to]');
const bench = 'benchmarks/jawildtext/';
const root = 'cache/jw/joint11/';
const out =
  (process.env.PEN_OUTPUT || root) + '/' + (mode === 'raster' ? 'raster' : 'aug' + f) + '/';
fs.mkdirSync(out, { recursive: true });
const raster = mode === 'raster';
const json = (p) => JSON.parse(fs.readFileSync(p));
const hold = new Set(raster ? [] : json(root + 'folds.json')[+f]);
const writers = mode === 'samples' ? json(bench + 'ref.json').map((r) => r.writer) : null;
const delta = raster ? null : powerBlocks(await readFile('cache/hand-ctc/adapt-' + f + '.bin'));
const net = await openCTC(readFile, delta?.update);
delta?.end();
let w, h, meta, chunks, counts;

function capture({ line, cells, initial, ps, base, reader }) {
  if (raster) {
    const boxes = cells.map((c) => pageBox(line, c, w, h));
    const views = [];
    // Vertical examples train the path model only. Preserve their row order.
    if (!line.vertical) {
      for (const a of [
        [21.75, 1.25, 0],
        [19.5, 1.5, 2],
        [24, 1.11, 1],
      ]) {
        const view = lineInput(line, cells, ...a);
        if (!view) continue;
        const { x, ...opts } = view;
        views.push(opts);
        chunks.push(Buffer.from(Uint8Array.from(x, (z) => Math.round(z * 255))));
      }
    }
    meta.push({ boxes, views });
  } else {
    const adapted = evidence(line, cells, net);
    const extra = alternatives(line, reader);
    chunks.push(
      samples(line, base, cells, initial, ps, adapted, extra, reader, counts) ?? Buffer.alloc(12),
    );
  }
  return base;
}

const recognize = await createHandwritingReader(readFile, jointReader(net, capture));
for (let k = +start; k < +end; k++) {
  if (!raster && hold.has(k) !== (mode === 'oracle')) continue;
  const file = bench + 'images/' + k;
  [w, h] = json(file + '.shape');
  const gray = fs.readFileSync(file + '.gray');
  if (gray.length !== w * h) throw Error('Bad input dimensions for page ' + k);
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < gray.length; i++) {
    rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = gray[i];
    rgba[4 * i + 3] = 255;
  }
  meta = [];
  chunks = [];
  if (!raster) {
    const writer = writers ? String(writers[k]) : 'test';
    if (writers && !/^[0-9]+$/.test(writer)) throw Error('Invalid writer ID');
    counts = statistics(fs.readFileSync(root + 'counts' + f + '/' + writer + '.bin'));
  }
  const { vertical, lines } = recognize(rgba, w, h);
  if (lines.length !== (raster ? meta : chunks).length)
    throw Error('Inconsistent capture for page ' + k);
  if (raster) {
    fs.writeFileSync(out + k + '.json', JSON.stringify({ vertical, meta }));
    fs.writeFileSync(out + k + '.gray', Buffer.concat(chunks));
  } else fs.writeFileSync(out + k + '.bin', deflateRawSync(Buffer.concat(chunks), { level: 1 }));
  console.log(mode, f, k, lines.length);
}
