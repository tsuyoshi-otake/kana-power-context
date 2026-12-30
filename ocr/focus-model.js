import { powerBlocks } from './pen-weights.js';
import { focusGrid, focusTile } from './focus-grid.js';
import { pageBox } from './hand-page.js';
import { baseline, strip } from './stream-input.js';
import { streamPage } from './stream-page.js';
import { config } from './hand-ctc-config.js';

function dense(net, params, m, n) {
  const a = params.layer(m, n, 12),
    run = net.projection(a);
  return (rows) => {
    const v = run(rows),
      out = [];
    for (let i = 0; i < v.length; i++) v[i] += a.bias[i % m];
    for (let k = 0; k < v.length; k += m) out.push(v.subarray(k, k + m));
    return out;
  };
}
const utf = (b) => new TextDecoder('utf-16le', { fatal: true }).decode(b);
export function openFocus(net, data, tune, seq) {
  if (data.length < 8) throw Error('Missing focus parameters');
  const view = new DataView(data.buffer, data.byteOffset, data.length),
    n = view.getUint16(4, true);
  if (
    seq.length < 8 ||
    n !== new DataView(seq.buffer, seq.byteOffset, seq.length).getUint16(4, true)
  )
    throw Error('Invalid focus class count');
  if (view.getUint32(0) !== 0x464f4331 || view.getUint16(6, true) !== 12 || n < 1000 || n > 1900)
    throw Error('Invalid focus model');
  const labels = [
    ...(config.alphabet + utf(tune.subarray(4, 1084)) + utf(seq.subarray(8, 8 + (n - 922) * 2))),
  ];
  if (labels.length !== n || new Set(labels).size !== n) throw Error('Invalid focus labels');
  const p = powerBlocks(data.subarray(8));
  const input = dense(net, p, 368, 900),
    mix = dense(net, p, 208, 368),
    center = dense(net, p, 7, 368),
    emit = dense(net, p, n, 208);
  p.end();
  return (frame) => {
    const g = focusGrid(frame),
      count = g.length / 90;
    const features = input(
      Array.from({ length: count }, (_, t) => focusTile(g, t, frame.vertical)),
    );
    for (const a of features) for (let i = 0; i < a.length; i++) a[i] = Math.max(0, a[i]);
    const offset = center(features).map((a) => {
      const max = Math.max(...a);
      let s = 0;
      for (let i = 0; i < 7; i++) s += a[i] = Math.exp(a[i] - max);
      for (let i = 0; i < 7; i++) a[i] /= s;
      return a;
    });
    // Every nearby window votes for the next character center on the strip.
    const vote = offset.map((v, t) => {
      let s = 0;
      for (let k = -2; k <= 2; k++)
        if (offset[t + k])
          s += offset[t + k][3 - k] * (k === 0 ? 1.45 : Math.abs(k) === 1 ? 0.7 : 0.42);
      return s;
    });
    const pos = [];
    for (let i = 0; i < count; i++) {
      if (vote[i] < 0.45 || vote[i] < (vote[i - 1] || 0) || vote[i] <= (vote[i + 1] || 0)) continue;
      pos.push(i);
    }
    if (!pos.length) return [];
    const vectors = mix(pos.map((i) => features[i]));
    for (const v of vectors) {
      let ss = 1e-8;
      for (const x of v) ss += x * x;
      const s = 1 / Math.sqrt(ss);
      for (let i = 0; i < v.length; i++) v[i] *= s;
    }
    return emit(vectors).map((scores, k) => {
      const i = pos[k];
      const sum = vote[i] + (vote[i - 1] || 0) + (vote[i + 1] || 0);
      const center = i + ((vote[i + 1] || 0) - (vote[i - 1] || 0)) / sum;
      const mid = (3 * center - frame.pad) * frame.step;
      let max = -Infinity;
      for (let j = 2; j < n; j++) if (scores[j] > max) max = scores[j];
      let den = 0;
      const top = [];
      for (let j = 2; j < n; j++) {
        const diff = scores[j] - max;
        den += Math.exp(0.95 * diff);
        if (diff >= -10) top.push([labels[j], diff]);
      }
      top.sort((a, b) => b[1] - a[1]);
      return { mid, strength: vote[i], peak: max, prob: 1 / den, ranks: top.slice(0, 12) };
    });
  };
}

export function scanFocus(model, rgba, w, h, vertical) {
  const page = streamPage(rgba, w, h).page;
  const out = [];
  if (page.vertical !== vertical) return out;
  for (const line of page.lines) {
    const b = baseline(line);
    if (!b) continue;
    const box = pageBox(line, { x: 0, y: 0, width: line.w, height: line.h }, w, h);
    const frames = [0, 1, 2].map((t) => strip(line, b, t)).filter(Boolean);
    if (frames.length) out.push({ box, vertical, side: b.side, views: frames.map(model) });
  }
  return out;
}
