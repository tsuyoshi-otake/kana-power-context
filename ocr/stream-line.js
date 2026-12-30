import { trimPage } from './paper-edge.js';
import { peakEvidence, refinePeak } from './peak.js';
import { faintFallback } from './faint.js';
import { inOrder } from './read-order.js';
import { directContext, soloOptical } from './stream-preset.js';
import { alignInk } from './stream-axis.js';
import { maskOf } from './hand-lines-ink.js';
import { streamCells } from './stream-consensus.js';
import { decodeInk } from './stream-vote.js';
import { streamPage } from './stream-page.js';
import { reading } from './hand-page.js';
// A cropped line can be decoded on its own. No page layout or character
// segmentation is called from this entry point.
export function lineInk(rgba, w, h, vertical = false) {
  if (
    !(rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray) ||
    typeof vertical !== 'boolean'
  )
    throw TypeError('Invalid line input');
  const raw = maskOf(rgba, w, h);

  let l = w,
    r = -1,
    t = h,
    b = -1;
  for (let i = 0; i < raw.length; i++)
    if (raw[i]) {
      const x = i % w,
        y = (i / w) | 0;
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      b = Math.max(b, y);
    }
  if (r - l < 3 || b - t < 3) return null;
  const W = r - l + 1,
    H = b - t + 1;
  const ink = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) ink.set(raw.subarray((j + t) * w + l, (j + t) * w + l + W), j * W);
  const line = {
    w: W,
    h: H,
    vertical,
    ink,
    origin: vertical ? t : l,
    cross: vertical ? l : t,
    slope: 0,
    scale: (vertical ? W : H) * 0.79,
  };
  return alignInk(line);
}
export function inkReader(stream, resources) {
  function decode(line, w, h) {
    const result = stream.predict(line, undefined, soloOptical);
    if (!result?.views.length) return null;
    const seq = decodeInk(result, resources).map((p) =>
      refinePeak(p, peakEvidence(line, p, result.side, resources.peaks), directContext),
    );
    if (!seq.length) return null;
    return {
      row: reading(line, streamCells(seq, line, result.side), w, h),
      hints: seq.map((item) => item.ranks),
    };
  }
  function fromLines(input, vertical, w, h, progress) {
    const raw = [],
      hints = [];
    for (const [i, line] of input.entries()) {
      const row = decode(line, w, h);
      if (row) {
        raw.push(row.row);
        hints.push(row.hints);
      }
      progress?.(i + 1, input.length);
    }
    const predicted = resources.revise(
      raw,
      true,
      {
        ...directContext,
        lex: resources.lex,
        cloze: resources.window(raw.flatMap((l) => l.characters)),
      },
      hints,
    );
    const lines = inOrder(predicted, vertical);
    return { kind: 'text', vertical, text: lines.map((l) => l.text).join('\n'), lines };
  }
  function once(rgba, w, h, progress) {
    if (!(rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray))
      throw TypeError('Invalid pixels');
    const { vertical, lines } = streamPage(rgba, w, h).page;
    return fromLines(lines, vertical, w, h, progress);
  }
  function page(rgba, w, h, progress) {
    return trimPage(faintFallback(once(rgba, w, h, progress), rgba, w, h, once), rgba, w, h, once);
  }
  page.once = once;
  page.line = (rgba, w, h, vertical = false) => {
    const line = lineInk(rgba, w, h, vertical);
    return fromLines(line ? [line] : [], vertical, w, h);
  };
  return page;
}
