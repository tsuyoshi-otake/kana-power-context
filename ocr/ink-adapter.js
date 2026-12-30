// A 7 x 7 histogram of ink and unsigned gradient directions. Never rotate
// upright glyphs in a vertical line. The same code generates training data.
export function inkFeatures(line, b) {
  const { x, y, width: w, height: h } = b;
  const n = 28,
    m = 7,
    stride = n + 2;
  const a = new Float32Array(stride * stride);
  // Area resampling handles thin strokes on scans of different resolutions.
  const stepX = n / (0.81 * w + 0.19 * Math.max(w, h));
  const stepY = n / (0.81 * h + 0.19 * Math.max(w, h));
  const ox = (n - stepX * w) / 2,
    oy = (n - stepY * h) / 2;
  for (let j = 0; j < h; j++) {
    const off = (j + y) * line.w + x;
    const y0 = oy + j * stepY,
      y1 = Math.min(n, y0 + stepY);
    for (let i = 0; i < w; i++) {
      if (!line.ink[off + i]) continue;
      const x0 = ox + i * stepX,
        x1 = Math.min(n, x0 + stepX);
      for (let r = y0 | 0; r < y1; r++) {
        const dy = Math.min(r + 1, y1) - Math.max(y0, r);
        for (let c = x0 | 0; c < x1; c++)
          a[(r + 1) * stride + c + 1] += dy * (Math.min(c + 1, x1) - Math.max(c, x0));
      }
    }
  }
  const f = new Float32Array(m * m * 5);
  for (let r = 1; r <= n; r++)
    for (let c = 1; c <= n; c++) {
      const j = r * stride + c;
      const dx =
        2 * (a[j + 1] - a[j - 1]) +
        a[j + 1 - stride] -
        a[j - 1 - stride] +
        a[j + 1 + stride] -
        a[j - 1 + stride];
      const dy =
        2 * (a[j + stride] - a[j - stride]) +
        a[j + stride + 1] -
        a[j - stride + 1] +
        a[j + stride - 1] -
        a[j - stride - 1];
      const X = Math.abs(dx),
        Y = Math.abs(dy);
      if (!(X + Y + a[j])) continue;
      const primary = X > Y ? 0 : 2,
        diagonal = dx * dy < 0 ? 3 : 1;
      const base = Math.abs(X - Y),
        diag = Math.min(X, Y) * 1.41421356237;
      const u = (c - 0.5) * 0.25 - 0.5,
        v = (r - 0.5) * 0.25 - 0.5;
      const U = Math.floor(u),
        V = Math.floor(v);
      for (let yi = Math.max(0, V); yi <= Math.min(m - 1, V + 1); yi++)
        for (let xi = Math.max(0, U); xi <= Math.min(m - 1, U + 1); xi++) {
          const wgt = (1 - Math.abs(yi - v)) * (1 - Math.abs(xi - u));
          const k = (yi * m + xi) * 5;
          f[k + primary] += base * wgt;
          f[k + diagonal] += diag * wgt;
          f[k + 4] += 3 * a[j] * wgt;
        }
    }
  let sum = 0;
  for (let i = 0; i < f.length; i++) sum += f[i];
  for (let i = 0; i < f.length; i++) f[i] = Math.sqrt(f[i] / Math.max(1e-8, sum));
  return f;
}
import { decode, linear } from '../web/models.js?v=4';
import { config } from './hand-ctc-config.js';
import { horizontal } from './pen-graph.js';

export function openInk(bytes, labels) {
  const a = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    bytes.byteLength !== 108024 ||
    a.getUint32(0) !== 0x49574131 ||
    a.getUint16(4, true) !== 1000 ||
    a.getUint16(6, true) !== 245
  )
    throw Error('Invalid glyph model');
  const known = [...labels.slice(0, 6541), ...config.alphabet];
  const keys = Array.from({ length: 1000 }, (_, i) => known[a.getUint16(8 + 2 * i, true)]);
  if (new Set(keys).size !== 1000 || keys.some((c) => !c || c === 'REJECT'))
    throw Error('Invalid glyph labels');
  const ids = new Map(keys.map((c, i) => [c, i]));
  const bytesCopy = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 2008;
  const read = (n) => bytesCopy.slice(p, (p += n));
  const floats = (n) => new Float32Array(read(n * 4).buffer);
  const model = decode({ q: read(98000), g: floats(4), s: floats(1000), b: floats(1000) }, '');
  return (features) => {
    const logits = linear(features, model);
    let best = -Infinity,
      next = -Infinity,
      k = -1;
    for (let j = 0; j < logits.length; j++) {
      const v = logits[j];
      if (v > best) {
        next = best;
        best = v;
        k = j;
      } else if (v > next) next = v;
    }
    return { best, next, top: keys[k], value: (c) => logits[ids.get(c)] };
  };
}
export function observe(g, line, e, model) {
  const b = horizontal(e.box, g.vertical);
  if (
    Math.min(b.width, b.height) < 3 ||
    Math.max(b.width, b.height) < 0.45 * g.side ||
    e.box.width > g.side * 1.7 ||
    e.box.height < 0.35 * g.side
  )
    return;
  return model(inkFeatures(line, b));
}
const han = (c) => /^\p{Script=Han}$/u.test(c);
const type = (c) =>
  han(c)
    ? 1
    : /^[ぁ-ゖ]$/u.test(c)
      ? 2
      : /^[ァ-ヺー]$/u.test(c)
        ? 3
        : /^[0-9]$/.test(c)
          ? 4
          : /^[a-zA-Z]$/.test(c)
            ? 5
            : 0;
// Apply the auxiliary readout as independent evidence. Constrain cross-script
// changes and keep literal readings for punctuation and weak proposals.
export function adapt(g, line, model) {
  for (const e of g.edges) {
    const t = e.list[0],
      s = type(t.c);
    if (!s) continue;
    const info = observe(g, line, e, model);
    if (!info) continue;
    const { best, next, top, value } = info;
    const d = best - next,
      a = type(top);
    if (!a || best < 3.75) continue;
    const strength = Math.max(0, Math.min(1, (best - 3.5) / 2)) * (0.72 + 0.28 * Math.min(1, d));
    const factor = s === 1 ? 1.65 : s === 2 ? 0.58 : 1.08;
    const z = t.score;
    const list = [];
    const topLoss = value(t.c) === undefined ? 1.5 : Math.min(4.2, Math.max(0, best - value(t.c)));
    let present = false;
    for (const q of e.list) {
      if (q.c === top) present = true;
      const v = value(q.c);
      const loss = v === undefined ? topLoss : Math.min(topLoss + 2, best - v);
      let adj = topLoss - loss;
      if (type(q.c) !== s && adj > 0) adj *= a > 3 || s > 3 ? 0.22 : 0.65;
      if (s > 3) adj *= 0.43;
      const delta = z - q.score;
      const gap = q.c === top && s === a ? Math.min(delta, 3.75 + 0.3 * delta) : delta;
      list.push({ c: q.c, score: z - gap + factor * strength * adj });
    }
    if (!present && s === a && s <= 3) {
      if (d > 0.5 && best > 4.75)
        list.push({ c: top, score: z - 4.3 + factor * strength * topLoss });
      else if (d > 0.35 && best > 5.1)
        list.push({ c: top, score: z - 5.4 + factor * strength * topLoss });
    }
    list.sort((p, q) => q.score - p.score);
    const loc = 0.36 * Math.min(2, Math.max(-1.5, best - (a === 1 ? 5.65 : 6.65)));
    const shift = z + loc - list[0].score;
    for (const q of list) q.score += shift;
    e.list = list;
  }
}
