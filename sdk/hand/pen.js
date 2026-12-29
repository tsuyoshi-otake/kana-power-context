import { createHandwritingReader as open } from './reader.js';
import { fetchBytes } from '../../web/models.js';
import { openCTC } from '../../ocr/hand-ctc-net.js';
import { jointReader } from '../../ocr/hand-japanese.js';
import { powerBlocks } from '../../ocr/pen-weights.js';
import { evidence } from '../../ocr/pen-adapt.js';
import { alternatives } from '../../ocr/pen-graph.js';
import { rerank, pathScore } from '../../ocr/pen-decode.js';
import { statistics } from '../../ocr/pen-features.js';

export async function openModel(read, bytes, expected) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== expected)
    throw new Error('Invalid handwriting model');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x4a504c31) throw new Error('Invalid handwriting format');
  const a = 12 + view.getUint32(4, true);
  const b = a + view.getUint32(8, true);
  const delta = powerBlocks(bytes.subarray(12, a));
  const net = await openCTC(read, delta.update);
  delta.end();
  const counts = statistics(bytes.subarray(a, b));
  const score = pathScore(bytes.subarray(b));
  return open(
    read,
    jointReader(net, ({ line, cells, initial, ps, base, reader }) => {
      const adapted = evidence(line, cells, net);
      return rerank(
        line,
        base,
        cells,
        initial,
        ps,
        adapted,
        alternatives(line, reader),
        reader,
        counts,
        score,
      );
    }),
  );
}

// The builder binds one SHA-256 digest and packages only that fold.
export async function createHandwritingReader(read = fetchBytes) {
  const expected = typeof PEN_DIGEST === 'string' ? PEN_DIGEST : null;
  if (!expected) throw new Error('Build with --pen-paths');
  return openModel(read, await read('models/packed/pen.bin'), expected);
}
