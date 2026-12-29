import { config } from './hand-ctc-config.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function quantile(a, p) {
  a.sort((x, y) => x - y);
  return a[Math.floor(a.length * p)];
}
// Estimate the baseline from nearby large strokes, without snapping a
// sample to the first pass's proposed left or right character boundaries.
export function lineInput({ ink, w, h, vertical }, cells, scale = 21, gain = 1.25, shift = 0) {
  if (vertical || !cells.length || w < 5 || h < 6) return null;
  const side = quantile(
    cells.map((b) => b.height),
    0.7,
  );
  if (side < 6) return null;
  const step = Math.max(0.6, side / scale);
  const pad = 4 + shift;
  const width = 4 * Math.ceil((w / step + pad + 4) / 4);
  if (width > 2400) return null;
  const x = new Float32Array(width * 32);
  const usable = cells.filter((b) => b.height > side * 0.51 && b.height < side * 1.52);
  if (!usable.length) return null;
  const center = quantile(
    usable.map((c) => c.y + c.height * 0.5),
    0.5,
  );
  for (let t = 0; t < width; t++) {
    let den = 0.27,
      mid = center * den;
    for (const c of usable) {
      const dx = Math.abs((t + 0.5 - pad) * step - c.x - c.width / 2) / side;
      if (dx >= 2.5) continue;
      const q = 1 - dx / 2.5;
      mid += q * (c.y + c.height * 0.5);
      den += q;
    }
    mid /= den;
    const l = (t - pad) * step,
      r = l + step;
    if (l >= w || r <= 0) continue;
    for (let j = 0; j < 32; j++) {
      const a = mid + (j - 16) * step,
        b = a + step;
      let sum = 0;
      for (let y = Math.max(0, Math.floor(a)); y < Math.min(b, h); y++) {
        const sy = Math.min(y + 1, b) - Math.max(y, a);
        for (let u = Math.max(0, Math.floor(l)); u < Math.min(r, w); u++)
          if (ink[y * w + u]) sum += sy * (Math.min(u + 1, r) - Math.max(u, l));
      }
      x[j * width + t] = Math.min(1, (gain * sum) / (step * step));
    }
  }
  return { x, width, pad, step, side };
}

// Keep repeated letters separated by a blank. The localization heads
// predict a subcolumn offset and the width of the occupied region.
export function emissions(logits, frame, cut = 0) {
  const { alphabet } = config;
  const n = alphabet.length,
    { step, pad, side } = frame;
  const result = [];
  let last = 0;
  for (let a = 0, t = 0; a < logits.length; a += n + 2, t++) {
    let best = 1;
    for (let j = 2; j < n; j++) if (logits[a + j] > logits[a + best]) best = j;
    const margin = logits[a + best] - logits[a];
    if (margin < cut) {
      last = 0;
      continue;
    }
    if (last === best && result.at(-1).margin >= margin) continue;
    if (last === best) result.pop();
    last = best;
    const delta = clamp(logits[a + n], -0.5, 0.5);
    const mid = (4 * (t + 0.5 + delta) - pad) * step;
    const width = clamp(logits[a + n + 1], 0.08, 1.55) * 24 * step;
    const ranks = [];
    let den = 0;
    for (let j = 1; j < n; j++) {
      const v = logits[a + j] - logits[a + best];
      if (v < -20) continue;
      den += Math.exp(v * 0.73);
      if (ranks.length === 5 && ranks[4].v >= v) continue;
      ranks.push({ c: alphabet[j], v });
      ranks.sort((p, q) => q.v - p.v);
      if (ranks.length > 5) ranks.pop();
    }
    result.push({ c: alphabet[best], mid, width, side, margin, ranks, prob: 1 / den });
  }
  return result;
}
export function readFrames(line, cells, net, views) {
  return views.map((args) => {
    const f = lineInput(line, cells, ...args);
    return f ? emissions(net.sequence(f.x, f.width), f) : [];
  });
}
