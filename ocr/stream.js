import { ribbon, tile } from './ribbon.js';
import { openVision } from './vision.js';
import { combineScales } from './emission.js';
import { opticalPreset } from './stream-preset.js';
import { powerBlocks } from './pen-weights.js';
import { feature } from './stream-features.js';
import { baseline, strip, passes } from './stream-input.js';

function block(net, params, rows, cols, banks) {
  const layer = params.layer(rows, cols, banks),
    run = net.projection(layer);
  return (vs, relu = true, skip = null) => {
    const out = run(vs);
    for (let i = 0; i < out.length; i++) {
      const v = out[i] + layer.bias[i % rows];
      out[i] = (relu ? Math.max(0, v) : v) + (skip ? skip[i] : 0);
    }
    return out;
  };
}
function chunks(vector, size) {
  return Array.from({ length: vector.length / size }, (_, t) =>
    vector.subarray(t * size, (t + 1) * size),
  );
}
function neighbors(x, dim, d) {
  const rows = chunks(x, dim);
  return rows.map((a, i) => {
    const out = new Float32Array(dim * 3);
    out.set(a, dim);
    if (i >= d) out.set(rows[i - d], 0);
    if (i + d < rows.length) out.set(rows[i + d], dim * 2);
    return out;
  });
}
// Only the acquisition step sees ink. All transitions operate on the full time axis.
// Unlisted glyphs have a distinct class, separate from the CTC blank.
export function openSequence({ net, labels: original }, raw, vision) {
  if (raw.length < 8 || original.length !== 922) throw Error('Bad sequence model');
  const hdr = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const n = hdr.getUint16(4, true),
    banks = hdr.getUint16(6, true);
  const joint = hdr.getUint32(0) === 0x53455133;
  if (
    (!joint && hdr.getUint32(0) !== 0x53455132) ||
    n < 922 ||
    n > 2048 ||
    !(banks === 8 || banks === 12)
  )
    throw Error('Bad sequence model');
  const start = 8 + 2 * (n - 922);
  const labels = [
    ...original,
    ...new TextDecoder('utf-16le', { fatal: true }).decode(raw.subarray(8, start)),
  ];
  if (labels.length !== n || new Set(labels).size !== n) throw Error('Invalid CTC vocabulary');
  const visual = vision ? openVision(net, labels, vision) : null;
  const p = powerBlocks(raw.subarray(start));
  const reduce = block(net, p, 110, 187, banks),
    merge = block(net, p, 100, 330, banks),
    span = block(net, p, 100, 300, banks),
    emit = block(net, p, 182, 100, banks),
    wide = block(net, p, 160, 187, banks),
    mix = block(net, p, 180, 480, banks),
    extra = block(net, p, 182, 180, banks),
    classify = block(net, p, n, 180, banks);
  const stroke = joint ? block(net, p, 120, 628, banks) : null;
  const temporal = joint ? block(net, p, 120, 460, banks) : null;
  const fusion = joint ? block(net, p, 182, 120, banks) : null;
  p.end();
  function augment(rows, v, frame, grid) {
    if (!frame || grid?.length !== 63 * rows.length) throw Error('Missing joint image features');
    const patches = rows.map((row, t) => {
      const a = new Float32Array(628);
      a.set(row);
      a.set(tile(grid, t, frame.vertical), 187);
      return a;
    });
    const z = stroke(patches);
    const context = neighbors(z, 120, 2).map((u, t) => {
      const b = new Float32Array(460);
      b.set(u);
      b.set(v.subarray(100 * t, 100 * t + 100), 360);
      return b;
    });
    return fusion(chunks(temporal(context, true, z), 120), false);
  }
  function normalize(vector, length) {
    let sum = 0,
      ss = 0;
    for (const a of vector) {
      sum += a;
      ss += a * a;
    }
    const mean = sum / 180;
    const inv = length / Math.sqrt(Math.max(1e-12, ss - 180 * mean * mean));
    for (let i = 0; i < 180; i++) vector[i] = (vector[i] - mean) * inv;
  }
  function forward(x, frame, grid) {
    if (x.length % 187 || !x.length || x.length > 600 * 187) throw Error('Invalid stream length');
    const rows = chunks(x, 187);
    const u = reduce(rows);
    const v = merge(neighbors(u, 110, 1));
    const h = span(neighbors(v, 100, 3), true, v);
    const y = emit(chunks(h, 100), false);
    const r = extra(chunks(mix(neighbors(wide(rows), 160, 1)), 180), false);
    if (joint) {
      const a = augment(rows, v, frame, grid);
      for (let j = 0; j < a.length; j++) r[j] += a[j];
    }
    const vectors = rows.map((row, t) => {
      const z = new Float32Array(180),
        b = t * 182;
      for (let i = 0; i < 180; i++) z[i] = row[i] + y[b + i];
      normalize(z, Math.sqrt(180));
      for (let i = 0; i < 180; i++) z[i] += r[b + i];
      normalize(z, 1);
      return z;
    });
    const logits = classify(vectors, false);
    for (const [t, row] of rows.entries()) {
      const a = t * n,
        b = t * 182;
      logits[a] = 11.8 + 2.2 * row[180] + 1.5 * row[186] + y[b + 180] + r[b + 180];
      logits[a + 1] = 8.3 + 2.65 * row[181] + y[b + 181] - 5 + r[b + 181];
    }
    return logits;
  }
  function decode(x, frame, grid = joint ? ribbon(frame) : null) {
    const logits = forward(x, frame, grid),
      n = labels.length;
    const events = [];
    for (let a = 0, t = 0; a < logits.length; a += n, t++) {
      let best = 1;
      for (let i = 2; i < n; i++) if (logits[a + i] > logits[a + best]) best = i;
      const top = logits[a + best];
      const gap = top - logits[a];
      if (gap < -3) continue;
      const mid = (4 * t + 2 - frame.pad) * frame.step;
      const ranks = [];
      let den = 0;
      for (let j = 1; j < n; j++) {
        const d = logits[a + j] - top;
        if (d < -18) continue;
        den += Math.exp(d * 0.8);
        if (d >= -9) ranks.push([labels[j], d]);
      }
      ranks.sort((a, b) => b[1] - a[1]);
      events.push({ t, mid, gap, c: labels[best], ranks: ranks.slice(0, 10), prob: 1 / den });
    }
    return events;
  }
  function predict(line, count = passes.length, settings = opticalPreset) {
    const b = baseline(line);
    if (!b) return null;
    const views = [];
    for (let j = 0; j < count; j++) {
      const frame = strip(line, b, j);
      if (frame) {
        const x = feature(net, frame);
        const grid = joint ? ribbon(frame) : undefined;
        const e = decode(x, frame, grid);
        views.push(visual ? visual.assess(frame, x, e, grid) : e);
      }
    }
    const obs = { views, side: b.side };
    return visual ? combineScales(obs, settings) : obs;
  }
  return { predict, decode, forward };
}
