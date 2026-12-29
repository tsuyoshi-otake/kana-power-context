import { decode, linear } from '../web/models.js?v=4';
import { encoded } from './hand-latin-data.js';

export const letters = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+-×=/()%:±πμλσ?';
let layers;
function model() {
  if (layers) return layers;
  const raw = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  let i = 0;
  const read = (n) => raw.slice(i, (i += n));
  const floats = (n) => new Float32Array(read(4 * n).buffer);
  const layer = (r, c) =>
    decode({ q: read(6 * Math.ceil(r / 10) * c), g: floats(6), s: floats(r), b: floats(r) }, '');
  layers = [layer(270, 386), layer(150, 270), layer(77, 150)];
  return layers;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const relu = (v) => Math.max(0, v);

// A 16x16 ink-density map, aspect and density, followed by eight
// half-wave rectified directional derivatives in each 4x4 block.
function features({ w, ink }, { x, y, width: W, height: H }) {
  const vector = new Float32Array(386);
  const f = new Float32Array(18 * 18);
  let sum = 0;
  for (let v = 0; v < 16; v++)
    for (let u = 0; u < 16; u++) {
      let count = 0,
        n = 0;
      let x0 = W >= 16 ? Math.round((u * W) / 16) : Math.floor(((u + 0.5) * W) / 16);
      let x1 = W >= 16 ? Math.round(((u + 1) * W) / 16) : x0 + 1;
      let y0 = H >= 16 ? Math.round((v * H) / 16) : Math.floor(((v + 0.5) * H) / 16);
      let y1 = H >= 16 ? Math.round(((v + 1) * H) / 16) : y0 + 1;
      for (let a = y0; a < y1; a++)
        for (let b = x0; b < x1; b++) {
          if (ink[(y + a) * w + x + b]) count++;
          n++;
        }
      const m = count / Math.max(1, n);
      vector[v * 16 + u] = m - 0.25;
      f[(v + 1) * 18 + u + 1] = m;
      sum += m;
    }
  vector[256] = 3 * (Math.min(2, W / H) - 0.7);
  vector[257] = 6 * (sum / 256 - 0.23);
  vector.fill(-0.3, 258);
  for (let v = 0; v < 16; v++)
    for (let u = 0; u < 16; u++) {
      const i = (v + 1) * 18 + u + 1;
      const dx = f[i + 1] - f[i - 1],
        dy = f[i + 18] - f[i - 18];
      const at = 258 + (v >> 2) * 4 + (u >> 2);
      let k = 0;
      for (const z of [dx, dy, (dx + dy) * 0.7071, (dx - dy) * 0.7071]) {
        vector[at + 16 * k++ + (z < 0 ? 64 : 0)] += (Math.abs(z) * 3) / 16;
      }
    }
  return vector;
}

export function classify(line, box) {
  const [a, b, c] = model();
  const logits = linear(linear(linear(features(line, box), a, relu), b, relu), c);
  return logits;
}

// Candidate boundaries at blank columns and valleys through touching strokes.
function partitions(line, cell, side) {
  const { w, ink } = line,
    { x, y, width, height } = cell;
  const spans = [];
  let start = -1;
  const cols = [];
  for (let i = x; i < x + width; i++) {
    let top = y + height,
      bottom = 0,
      bridge = 0,
      area = 0;
    for (let j = y; j < y + height; j++) {
      const p = j * w + i;
      if (!ink[p]) continue;
      if (i > x && ink[p - 1]) bridge++;
      area++;
      top = Math.min(j, top);
      bottom = j + 1;
    }
    cols.push({ top, bottom, bridge, area });
  }
  const steps = [];
  const rad = Math.max(1, Math.round(side * 0.09));
  const edge = (i) =>
    i <= 0 || i >= width ? Infinity : cols[i].bridge * 2 + Math.min(cols[i].area, cols[i - 1].area);
  for (let i = 0; i < width; i++) {
    if (!cols[i].area) {
      if (start !== -1) spans.push([start, i]);
      start = -1;
      continue;
    }
    if (start === -1) {
      start = i;
      continue;
    }
    if (width < side * 0.66 || i < start + rad || i + rad > width) continue;
    const val = edge(i);
    if (val > side * 0.26) continue;
    let cut = true;
    for (let j = 1; j <= rad; j++)
      if (edge(i - j) < val || edge(i + j) <= val) {
        cut = false;
        break;
      }
    if (cut) {
      spans.push([start, i]);
      start = i;
    }
  }
  if (start !== -1) spans.push([start, width]);
  if (!spans.length || spans.length > Math.min(64, 12 + (5 * width) / side)) return [];
  for (let i = 0; i < spans.length; i++) {
    let top = y + height,
      bottom = 0,
      area = 0,
      gap = 0;
    const left = spans[i][0];
    for (let j = i; j < spans.length; j++) {
      const [a, b] = spans[j];
      if (j > i) gap = Math.max(gap, a - spans[j - 1][1]);
      if (gap > 0.28 * side) break;
      for (let k = a; k < b; k++) {
        top = Math.min(cols[k].top, top);
        bottom = Math.max(cols[k].bottom, bottom);
        area += cols[k].area;
      }
      const W = b - left,
        H = bottom - top;
      if (W > 1.22 * side || H > 1.55 * side || area < 2) continue;
      const box = { x: x + left, y: top, width: W, height: H };
      if (H < side * 0.245 && W < side * 0.25) {
        steps.push({ i, end: j + 1, box, small: true });
        continue;
      }
      if (H < side * 0.17 && W < side * 0.35) continue;
      const raw = classify(line, box);
      const cut = i ? cols[left].bridge / side : 0;
      steps.push({
        i,
        end: j + 1,
        box,
        raw,
        penalty: cut * 24 + Math.max(0, gap / side - 0.05) * 5,
      });
    }
  }
  steps.spans = spans.map(([a, b]) => {
    let top = y + height,
      bottom = 0,
      area = 0;
    for (let k = a; k < b; k++) {
      top = Math.min(top, cols[k].top);
      bottom = Math.max(bottom, cols[k].bottom);
      area += cols[k].area;
    }
    return { left: x + a, right: x + b, top, bottom, area, cut: cols[a].bridge / side };
  });
  return steps;
}
const confusable = /^[ー一二三丁十七口〇ロニエハカイリルクンノソワコメスヘへろしらりのんくいこ]$/u;
const kana = (c) => /^[ァ-ヺー]$/u.test(c);

// The last logit is the competing non-Latin class. Keep one option for
// each of digits, uppercase, lowercase and operators until the path ends.
function choices(slot, side, guide) {
  const { box, raw, penalty = 0 } = slot;
  const H = box.height / side,
    W = box.width / side;
  if (slot.small) return [{ c: '.', score: 0.18, kind: 0, box, others: ['.', '、', '。'] }];
  const top = [],
    all = [];
  for (let i = 0; i < letters.length - 1; i++) {
    const c = letters[i],
      kind = i < 10 ? 0 : i < 36 ? 1 : i < 62 ? 2 : 3;
    let z = raw[i];
    if (kind === 0) z += 0.4;
    if (kind === 2 && H > 0.74) z -= 2.6;
    if (kind === 1 && H < 0.57) z -= 0.8;
    if (kind === 3 && c === '-') z -= 2;
    if (c === '=' && W > H * 1.1 && H < 0.6 && z > raw[76] - 9) z = Math.max(z, raw[76] + 5);
    if (c === '1' && H > 0.5 && W / H < 0.28) z = Math.max(z, raw[76] + 7.9);
    if (c === '0') z = Math.max(z, raw[24] + 0.55, raw[50] - 0.45);
    if (c === '5') z = Math.max(z, raw[28] - 1.45, raw[54] - 1.75);
    if (c === '2') z = Math.max(z, raw[35] - 1.35, raw[61] - 1.25);
    if (c === '8') z = Math.max(z, raw[11] - 1.75);
    if (c === '1') z = Math.max(z, raw[18] - 0.35, raw[47] - 0.4);
    if (c === 'l' && W / H < 0.25 && H > 0.53) z = Math.max(z, raw[76] + 5.8);
    if (c === 'I' && H > 0.5 && W / H < 0.28) z = Math.max(z, raw[76] + 7.8);
    if (H < 0.38 && kind < 2) z -= 1.5;
    if (H < 0.27 && kind < 3) z -= 3.2;
    if (H > 0.95 && kind === 2) z -= 0.8;
    if (c === '×' && H < 0.72) z = Math.max(z, raw[59] - 0.1);
    // A strong centre on the line can still contradict the isolated glyph.
    if (guide) z += 0.65 * clamp(guide.z[i] - guide.max, -7, 0);
    all.push({ z, c, kind });
    if (!top[kind] || z > top[kind].z) top[kind] = { z, c, kind };
  }
  all.sort((a, b) => b.z - a.z);
  const max = all[0].z;
  const others = all.slice(0, 5).map((a) => a.c);
  const evidence = clamp((max - raw[76]) * 0.265, -2.5, 2.45);
  const margin = clamp((max - all[1].z) * 0.08, 0, 0.48);
  const geo = clamp((0.76 - W / H) * 1.3, -1, 0.38) - Math.max(0, W - 0.72) * 3;
  return top
    .filter((b) => b.z >= max - 6)
    .map(({ z, c, kind }) => ({
      c,
      kind,
      box,
      others,
      score:
        evidence +
        margin +
        geo -
        penalty +
        (z - max) * 0.42 +
        (guide
          ? 0.34 * clamp(guide.margin, -4, 5) +
            0.17 * clamp(guide.z[letters.indexOf(c)] - guide.max, -5, 0) +
            0.21 * clamp(guide.center, -2, 2)
          : 0),
    }));
}
function pack(item) {
  const { box, c, others, score } = item;
  return {
    ...box,
    plain: c,
    choices: [c, ...others.filter((d) => d !== c)].slice(0, 5),
    confidence: clamp(0.46 + score * 0.14, 0.12, 0.95),
  };
}
export function mixedLine(line, cells, guide) {
  if (!cells.length) return cells;
  const vert = line.vertical;
  const side = cells.map((b) => (vert ? b.width : b.height)).sort((a, b) => a - b)[
    Math.floor(cells.length * 0.7)
  ];
  const first = cells.map((c) => c.choices[0]);
  const adjusted = cells.map((b, i) => {
    if (!i || b.mark || first[i] === 'ー') return b;
    const before = kana(first[i - 1]) || kana(cells[i - 1].plain);
    const after = kana(first[i + 1]) || kana(cells[i + 1]?.plain);
    if (!before || (!after && !kana(first[i - 2]) && i + 1 < cells.length)) return b;
    const along = vert ? b.height : b.width,
      thickness = vert ? b.width : b.height;
    if (along < side * 0.45 || thickness > side * 0.35 || along < 2.7 * thickness) return b;
    return { ...b, choices: ['ー', ...b.choices.filter((c) => c !== 'ー')].slice(0, 5) };
  });
  if (vert || side < 6) return adjusted;
  const start = 2.58;
  // A shared projection graph lets a Latin character straddle a Japanese
  // boundary. The Japanese hypothesis still covers the entire original
  // cell and protected cells cannot be consumed by a crossing edge.
  const spans = [],
    edges = [],
    originals = [],
    info = [];
  for (const [idx, b] of adjusted.entries()) {
    const c = b.choices[0];
    const visual = confusable.test(c) ? 0.5 : 1;
    const nearby =
      kana(c) &&
      ((kana(first[idx - 1]) && adjusted[idx - 1].confidence > 0.68) ||
        (kana(first[idx + 1]) && adjusted[idx + 1].confidence > 0.68));
    const block =
      (nearby ? 1.15 : 0) +
      clamp((b.confidence - 0.48) * 4, 0, 2.4) * visual +
      (/^\p{Script=Han}$/u.test(c) && !confusable.test(c) ? 0.55 : 0);
    const locked =
      !(guide && guide(b).margin > 1) &&
      ((b.confidence > 0.945 && visual === 1 && !b.mark) || (b.confidence > 0.98 && c === 'の'));
    const rows = locked ? [] : partitions(line, b, side);
    const base = spans.length;
    const gap = idx ? (b.x - adjusted[idx - 1].x - adjusted[idx - 1].width) / side : 0;
    info.push({ block, gap, c, base });
    if (!rows.spans) spans.push({ idx, locked: true });
    else {
      for (const r of rows.spans) spans.push({ ...r, idx });
      for (const slot of rows) (edges[base + slot.i] ??= []).push({ ...slot, to: base + slot.end });
    }
    originals[base] = { b, end: spans.length };
  }
  // A Japanese boundary can bisect a continuous stroke. Charge a cut
  // only when the Latin path keeps that boundary between two glyphs.
  for (let p = 1; p < spans.length; p++) {
    const left = spans[p - 1],
      right = spans[p];
    if (left.locked || right.locked || left.idx === right.idx) continue;
    const gap = (right.left - left.right) / side;
    if (gap > 0.16 || gap < -0.05) continue;
    if (gap === 0) {
      let count = 0;
      for (let y = Math.max(left.top, right.top); y < Math.min(left.bottom, right.bottom); y++) {
        const at = y * line.w + right.left;
        if (line.ink[at - 1] && line.ink[at]) count++;
      }
      right.join = count / side;
    }
    let top = Infinity,
      bottom = 0,
      area = 0;
    for (let a = p - 1; a >= Math.max(0, p - 4) && spans[a].idx === left.idx; a--) {
      const s = spans[a];
      top = Math.min(top, s.top);
      bottom = Math.max(bottom, s.bottom);
      area += s.area;
      let y = top,
        h = bottom,
        sum = area;
      for (let b = p; b < Math.min(spans.length, p + 4) && spans[b].idx === right.idx; b++) {
        const t = spans[b];
        y = Math.min(y, t.top);
        h = Math.max(h, t.bottom);
        sum += t.area;
        const width = t.right - s.left,
          height = h - y;
        if (width > side * 1.12 || height > side * 1.45) break;
        if (height < side * 0.25 || sum < 3 || width < 1) continue;
        const box = { x: s.left, y, width, height };
        const penalty = s.cut * 24 + Math.max(0, gap - 0.02) * 7 + 0.18 + info[right.idx].block;
        (edges[a] ??= []).push({
          i: a - info[left.idx].base,
          to: b + 1,
          box,
          raw: classify(line, box),
          penalty,
        });
      }
    }
  }
  const dp = [[{ score: 0, kind: -1 }]];
  for (let pos = 0; pos < spans.length; pos++) {
    const before = dp[pos];
    if (!before) continue;
    if (originals[pos]) {
      const { b, end } = originals[pos];
      (dp[end] ??= [])[4] = best(before.filter(Boolean), { original: b, kind: -1 });
    }
    const { c, block, gap } = info[spans[pos].idx];
    for (const slot of edges[pos] || []) {
      const out = (dp[slot.to] ??= []);
      for (const item of choices(slot, side, guide?.(slot.box))) {
        let high = out[item.kind]?.score ?? -Infinity;
        for (const prev of before) {
          if (!prev) continue;
          const isStart = prev.kind === -1;
          if (isStart && item.c === '.') continue;
          let cost = isStart
            ? start
            : prev.kind === item.kind
              ? 0
              : prev.kind === 3 || item.kind === 3
                ? 0.12
                : 0.82;
          if (item.c === '=' && isStart) cost += 0.7;
          if (!isStart && prev.item.c === '=' && item.kind === 0) cost -= 0.45;
          if (!isStart && prev.item.c === '=' && item.kind === 1 && item.c === 'I') cost += 0.6;
          if (!isStart && prev.kind === 0 && item.kind === 0) cost -= 0.18;
          if (!isStart && prev.kind === 2 && item.kind === 2) cost -= 0.36;
          if (!isStart && prev.kind === 1 && item.kind === 2) cost -= 0.2;
          if (!isStart && prev.kind === 1 && item.kind === 1) cost -= 0.12;
          if (!isStart && prev.kind === 0 && item.c === '%') cost -= 0.36;
          if (item.c === '.' && (prev.kind !== 0 || prev.item.c === '.')) cost += 1;
          if (item.c === '.' && prev.kind === 0) {
            const a = prev.item.box,
              b = item.box;
            if (b.y + b.height / 2 > a.y + a.height * 0.6 && b.x - a.x - a.width < 0.27 * side)
              cost -= 0.3;
          }
          if (slot.i && item.c === ')' && prev.item?.c !== '(') cost += 0.9;
          if (slot.i && /^[()/:]$/.test(item.c)) cost += 0.65;
          if (
            slot.i &&
            prev.item?.box &&
            item.c !== '.' &&
            prev.item.c !== '.' &&
            item.kind !== 3 &&
            prev.item.kind !== 3
          ) {
            const h1 = item.box.height,
              h0 = prev.item.box.height;
            const imbalance = Math.abs(Math.log(h1 / h0));
            cost += 0.75 * Math.max(0, imbalance - 0.34);
          }
          // Relative height and baseline agreement prefer whole characters
          // over narrow stroke fragments in a run of capitals or digits.
          if (!isStart && item.kind < 2 && prev.kind < 2 && item.c !== '.' && prev.item.c !== '.') {
            const a = prev.item.box,
              b = item.box;
            const dy = Math.abs(a.y + a.height - b.y - b.height) / side;
            const dh = Math.abs(a.height - b.height) / side;
            const dx = (b.x - a.x - a.width) / side;
            const skew = Math.max(0, dy - 0.12) + Math.max(0, dh - 0.17);
            cost += 2.4 * skew;
            if (prev.kind === item.kind && dy < 0.18 && dh < 0.26 && dx < 0.32) cost -= 0.55;
            if ((a.width < 0.25 * a.height || b.width < 0.25 * b.height) && dx < 0.045) cost += 1.5;
          }
          if (slot.i) cost += 0.24;
          if (spans[pos].join) cost += spans[pos].join * 24;
          let score = prev.score + item.score - cost - 0.15;
          if (!slot.i)
            score -=
              (c === 'ニ' && item.c === '=' ? 0.1 : block) +
              (isStart ? 0 : Math.max(0, gap - 0.28) * 4);
          if (score > high) {
            out[item.kind] = { score, prev, kind: item.kind, item };
            high = score;
          }
        }
      }
    }
  }
  const states = dp[spans.length].filter(Boolean);
  const result = [];
  for (let step = best(states, {}).prev; step.prev; step = step.prev)
    result.push(step.original || pack(step.item));
  result.reverse();
  for (let i = 1; i < result.length - 1; i++) {
    const left = result[i - 1].choices[0],
      here = result[i].choices[0],
      right = result[i + 1].choices[0];
    let patch;
    if (/^\d$/.test(left) && /^\d$/.test(right)) {
      if (here === '、' || here === '。') patch = '.';
      if (here === 'x' || here === 'X') patch = '×';
    }
    if (patch)
      result[i] = {
        ...result[i],
        choices: [patch, ...result[i].choices.filter((c) => c !== patch)].slice(0, 5),
      };
  }
  return result;
}
function best(states, props) {
  let prev = states[0];
  for (const q of states) if (q.score > prev.score) prev = q;
  return { score: prev.score, prev, ...props };
}
