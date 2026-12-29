// Normalize a single cropped character. The drawing guide is a CSS layer and
// never becomes part of the pixel buffer. This module has no DOM dependencies.
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const gray = (p) => (p[0] * 299 + p[1] * 587 + p[2] * 114) / 1000;

// Local contrast flattens shadows. A global threshold retains the interiors
// of broad strokes, and connected components remove isolated camera noise.
export function photoMask(rgba, w, h, adjust = 0, invert = false) {
  const lum = new Uint8Array(w * h),
    hist = new Uint32Array(256);
  const line = w + 1,
    sums = new Uint32Array(line * (h + 1));
  for (let i = 0; i < h; i++) {
    let row = 0;
    for (let j = 0; j < w; j++) {
      const k = i * w + j;
      const l = gray(rgba.subarray(k * 4, k * 4 + 3));
      lum[k] = Math.round(invert ? 255 - l : l);
      hist[lum[k]]++;
      row += lum[k];
      sums[(i + 1) * line + j + 1] = sums[i * line + j + 1] + row;
    }
  }
  const total = sums.at(-1);
  let weight = 0,
    low = 0,
    best = -1,
    cut = 0;
  for (let i = 0; i <= 254; i++) {
    weight += hist[i];
    low += i * hist[i];
    if (!weight || weight === lum.length) continue;
    const quality = (total * weight - low * lum.length) ** 2 / (weight * (lum.length - weight));
    if (quality > best) {
      best = quality;
      cut = i;
    }
  }
  const ink = new Uint8Array(w * h);
  if (best < 0) return ink;
  const r = Math.max(4, Math.round(Math.min(w, h) * 0.1));
  const mean = total / lum.length,
    limit = Math.min(cut, mean - 36) + adjust;
  for (let i = 0; i < h; i++)
    for (let j = 0; j < w; j++) {
      const a = Math.max(i - r, 0),
        b = Math.min(i + r + 1, h),
        c = Math.max(j - r, 0),
        d = Math.min(j + r + 1, w);
      const local =
        (sums[b * line + d] - sums[a * line + d] - sums[b * line + c] + sums[a * line + c]) /
        ((b - a) * (d - c));
      const k = i * w + j;
      if (lum[k] <= limit || lum[k] < local - Math.max(5, 20 - adjust * 0.45)) ink[k] = 1;
    }
  const queue = new Int32Array(w * h);
  const minArea = Math.max(3, Math.round(w * h * 0.00007));
  for (let i = 0; i < ink.length; i++) {
    if (ink[i] !== 1) continue;
    let end = 1;
    queue[0] = i;
    ink[i] = 255;
    for (let t = 0; t < end; t++) {
      const p = queue[t],
        x = p % w;
      for (let y = p - w; y <= p + w; y += w)
        for (let a = y - (x > 0 ? 1 : 0); a <= y + (x < w - 1 ? 1 : 0); a++) {
          if (ink[a] === 1) {
            ink[a] = 255;
            queue[end++] = a;
          }
        }
    }
    if (end < minArea) for (let p = 0; p < end; p++) ink[queue[p]] = 0;
  }
  return ink;
}

function lanczos(x) {
  const a = Math.abs(x);
  if (a < 1e-9) return 1;
  if (a >= 3) return 0;
  const p = Math.PI * a;
  return (Math.sin(p) * Math.sin(p / 3) * 3) / (p * p);
}
function taps(from, to) {
  const scale = from / to,
    width = Math.max(1, scale);
  return Array.from({ length: to }, (_, i) => {
    const mid = (i + 0.5) * scale;
    const lo = Math.max(0, Math.floor(mid - width * 3 + 0.5));
    const hi = Math.min(from, Math.floor(mid + width * 3 + 0.5));
    const coeffs = [];
    let weight = 0;
    for (let p = lo; p < hi; p++) {
      const value = lanczos((p + 0.5 - mid) / width);
      weight += value;
      coeffs.push(value);
    }
    return { lo, coeffs: coeffs.map((v) => v / weight) };
  });
}
function resize(src, w, h, tw, th) {
  const xt = taps(w, tw),
    yt = taps(h, th);
  const a = new Uint8Array(tw * h),
    out = new Uint8Array(tw * th);
  for (let i = 0; i < h; i++)
    for (let j = 0; j < tw; j++) {
      const { lo, coeffs } = xt[j];
      let val = 0;
      for (let k = 0; k < coeffs.length; k++) val += src[i * w + lo + k] * coeffs[k];
      a[i * tw + j] = clamp(Math.round(val), 0, 255);
    }
  for (let i = 0; i < th; i++)
    for (let j = 0; j < tw; j++) {
      const { lo, coeffs } = yt[i];
      let val = 0;
      for (let k = 0; k < coeffs.length; k++) val += a[(lo + k) * tw + j] * coeffs[k];
      out[i * tw + j] = clamp(Math.round(val), 0, 255);
    }
  return out;
}
export function normalize(ink, w, h) {
  let l = w,
    t = h,
    r = -1,
    b = -1,
    count = 0;
  for (let i = 0; i < h; i++)
    for (let j = 0; j < w; j++)
      if (ink[i * w + j]) {
        l = Math.min(l, j);
        t = Math.min(t, i);
        r = Math.max(r, j);
        b = Math.max(b, i);
        count++;
      }
  if (!count || count > w * h * 0.88) return null;
  const cw = r - l + 1,
    ch = b - t + 1,
    m = Math.floor(0.1 * Math.max(cw, ch));
  const a = cw + 2 * m,
    d = ch + 2 * m,
    frame = new Uint8Array(a * d);
  for (let i = 0; i < ch; i++)
    frame.set(ink.subarray((t + i) * w + l, (t + i) * w + r + 1), (i + m) * a + m);
  const scale = 64 / Math.max(a, d);
  const tw = Math.max(1, Math.floor(a * scale)),
    th = Math.max(1, Math.floor(d * scale));
  const crop = resize(frame, a, d, tw, th);
  const big = new Uint8Array(4096),
    x = (64 - tw) >> 1,
    y = (64 - th) >> 1;
  for (let i = 0; i < th; i++) big.set(crop.subarray(i * tw, (i + 1) * tw), (y + i) * 64 + x);
  return { big, small: resize(big, 64, 64, 32, 32) };
}

// Inverse-map the padded image so that shallow pen strokes stay connected.
function slant(big, a, b) {
  const ink = new Uint8Array(96 * 96);
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 96; x++) {
      const u = x - 16 + a * (y - 47.5),
        v = y - 16 + b * (x - 47.5);
      if (u < 0 || v < 0 || u >= 63 || v >= 63) continue;
      const i = Math.floor(u),
        j = Math.floor(v),
        k = j * 64 + i,
        dx = u - i,
        dy = v - j;
      const value =
        (1 - dy) * ((1 - dx) * big[k] + dx * big[k + 1]) +
        dy * ((1 - dx) * big[k + 64] + dx * big[k + 65]);
      if (value >= 51) ink[y * 96 + x] = Math.round(value);
    }
  return normalize(ink, 96, 96);
}

// Combine uncertain readings on the same scale as the language decoder.
// Discount views with close runners-up and give the untouched input two votes.
export function roughScores(vision, big, original, balanced = false) {
  const sum = new Float64Array(original.length);
  function add(scores, weight) {
    let best = -Infinity,
      next = -Infinity;
    for (const z of scores) {
      if (z > best) {
        next = best;
        best = z;
      } else if (z > next) next = z;
    }
    if (scores === original && best - next >= 4) return false;
    for (let i = 0; i < scores.length; i++)
      sum[i] += weight * Math.exp((scores[i] - next / 2) / 2.5);
    return true;
  }
  if (!add(original, 2)) return original;
  for (const sign of [-1, 1])
    for (const [a, b] of [
      [0.32, -0.28],
      [0.38, 0],
    ]) {
      const view = slant(big, sign * a, sign * b);
      if (view) add(vision(view.big, view.small, balanced), 1);
    }
  return sum.map((n) => 2.5 * Math.log(n));
}
