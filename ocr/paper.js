import { paperMask } from './contrast.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// Maximize concentration of horizontal ink projections over a coarse and a
// fine sweep. Bound the work on large camera images by sampling ink pixels.
export function findSlope(ink, w, h) {
  let total = 0;
  for (const v of ink) if (v) total++;
  if (total < 32) return 0;
  const step = Math.max(1, Math.ceil(total / 45000)),
    size = Math.ceil(total / step);
  const X = new Int32Array(size),
    Y = new Int32Array(size);
  const pad = Math.ceil(w * 0.1) + 2;
  for (let i = 0, n = 0, k = 0; i < ink.length; i++)
    if (ink[i] && n++ % step === 0) {
      X[k] = (i % w) - (w >> 1);
      Y[k++] = Math.floor(i / w) + pad;
    }
  function merit(slope) {
    const projection = new Int32Array(h + 2 * pad);
    for (let i = 0; i < size; i++) projection[Math.round(Y[i] - X[i] * slope)]++;
    let value = 0;
    for (let i = 1; i < projection.length - 1; i++) {
      const v = projection[i - 1] + 2 * projection[i] + projection[i + 1];
      value += v * v;
    }
    return value;
  }
  const none = merit(0);
  let slope = 0,
    best = none;
  const consider = (t) => {
    const s = Math.tan((t * Math.PI) / 180),
      v = merit(s);
    if (v > best) {
      best = v;
      slope = s;
    }
  };
  for (let a = -8; a <= 8; a += 0.5) consider(a);
  const center = (Math.atan(slope) * 180) / Math.PI;
  for (let i = -5; i <= 5; i++) consider(clamp(center + i / 10, -8, 8));
  return best > none * 1.018 ? slope : 0;
}

function stripRules(mask, w, h) {
  // Erase long straight runs only. Normal short bars (一 or ー) must survive.
  const limit = Math.max(75, Math.round(w * 0.27));
  for (let y = 0; y < h; y++) {
    const start = y * w;
    let x = 0;
    while (x < w) {
      if (!mask[start + x]) {
        x++;
        continue;
      }
      const a = x;
      while (x < w && mask[start + x]) x++;
      if (x - a >= limit) mask.fill(0, start + a, start + x);
    }
  }
}

// Filter isolated specks, retaining small marks belonging to the script.
// The ink-weighted height distribution provides a scale independent of DPI.
function clean(mask, w, h) {
  const minArea = clamp(Math.round((w * h) / 560000), 3, 12);
  const queue = new Int32Array(mask.length);
  const sizes = new Float64Array(h + 1);
  let total = 0;
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 255) continue;
    let n = 1,
      l = w,
      r = 0;
    queue[0] = start;
    mask[start] = 1;
    let end = start;
    for (let k = 0; k < n; k++) {
      const i = queue[k],
        x = i % w;
      l = Math.min(l, x);
      r = Math.max(r, x);
      end = Math.max(end, i);
      for (let j = i - w; j <= i + w; j += w) {
        for (let p = j - (x > 0 ? 1 : 0); p <= j + (x < w - 1 ? 1 : 0); p++) {
          if (mask[p] === 255) {
            mask[p] = 1;
            queue[n++] = p;
          }
        }
      }
    }
    const height = Math.floor(end / w) - Math.floor(start / w) + 1;
    const omit =
      n < minArea ||
      (height > h * 0.48 && height > 6 * (r - l + 1)) ||
      ((r - l > w * 0.78 || height > h * 0.72) && n > w * h * 0.04);
    if (omit) {
      for (let k = 0; k < n; k++) mask[queue[k]] = 0;
    } else {
      sizes[height] += n;
      total += n;
    }
  }
  for (let i = 0; i < mask.length; i++) if (mask[i]) mask[i] = 255;
  let acc = 0;
  for (let i = 1; i <= h; i++) if ((acc += sizes[i]) >= total * 0.82) return i;
  return 0;
}

export function preparePage(rgba, w, h, { threshold = 25, deskew = true } = {}) {
  const raw = paperMask(rgba, w, h, threshold);
  const slope = deskew ? findSlope(raw, w, h) : 0;
  // Preserve the margins. Store the inverse transform for clickable boxes.
  const pad = Math.ceil((Math.abs(slope) * w) / 2);
  const height = h + 2 * pad;
  const offsets = Int32Array.from(
    { length: w },
    (_, x) => pad - Math.round((x - (w >> 1)) * slope),
  );
  const ink = new Uint8Array(w * height);
  for (let i = 0; i < raw.length; i++) if (raw[i]) ink[i + offsets[i % w] * w] = 255;
  stripRules(ink, w, height);
  const scale = clean(ink, w, height);
  return { ink, w, h: height, slope, offsets, scale };
}

// Thin pen trails can join two letters. Open the binary ink with a cross
// scaled to the line, leaving light rows and detached marks alone.
export function trimTrails(page, lines) {
  const { ink, w, scale } = page;
  const radius = clamp(Math.round(scale / 50), 1, 4);
  for (const { t, b } of lines) {
    const row = ink.subarray(t * w, b * w);
    const core = new Uint8Array(row.length);
    let total = 0,
      kept = 0;
    for (let i = 0; i < row.length; i++) {
      if (!row[i]) continue;
      total++;
      const x = i % w;
      if (x < radius || x + radius >= w) continue;
      let r = 1;
      while (r <= radius && row[i - r] && row[i + r] && row[i - w * r] && row[i + w * r]) r++;
      if (r > radius) for (let d = -radius; d <= radius; d++) core[i + d] = core[i + w * d] = 255;
    }
    for (const value of core) if (value) kept++;
    if (kept < 0.8 * total || kept === total) continue;

    // Only remove thin runs attached at both ends. Neither an isolated
    // dakuten nor a trailing flick at the edge of a letter is a bridge.
    const queue = new Int32Array(total - kept);
    for (let start = 0; start < row.length; start++) {
      if (!row[start] || core[start]) continue;
      let left = w,
        right = -1,
        end = 1;
      queue[0] = start;
      core[start] = 1;
      for (let j = 0; j < end; j++) {
        const p = queue[j],
          x = p % w;
        for (let y = p - w; y <= p + w; y += w)
          for (let q = y - (x > 0 ? 1 : 0); q <= y + (x < w - 1 ? 1 : 0); q++) {
            if (!row[q]) continue;
            if (core[q] === 255) {
              left = Math.min(left, q % w);
              right = Math.max(right, q % w);
            } else if (!core[q]) {
              core[q] = 1;
              queue[end++] = q;
            }
          }
      }
      if (right - left >= scale * 0.11) for (let j = 0; j < end; j++) row[queue[j]] = 0;
    }
  }
}
