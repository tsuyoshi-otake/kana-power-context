import { paperResiduals } from './contrast.js';
// Smooth the opposite polarity at stroke scale. Dark ruling can dominate
// the extreme contrast tail of pale writing.
export function holdMask(rgba, w, h, fraction = 0.62) {
  if (Math.min(w, h) < 390) return;
  const { residuals: r, pivot } = paperResiduals(rgba, w, h);
  if (!pivot) return;
  const step = Math.max(1, Math.floor(r.length / 72000));
  const sample = new Int32Array(Math.floor(r.length / step));
  for (let q = 0; q < sample.length; q++) sample[q] = r[q * step + (q % step)];
  sample.sort();
  const n = sample.length;
  const a = sample[Math.floor(n * 0.007)],
    b = sample[n - 1 - Math.floor(n * 0.007)],
    sign = b === -a ? -Math.sign(pivot) : b > -a ? -1 : 1;
  const peak = Math.min(-a, b);
  if (
    peak <= 0 ||
    peak < Math.max(-a, b) * 0.24 ||
    sign * sample[sign > 0 ? n - 1 - Math.floor(n * 0.05) : Math.floor(n * 0.05)] < peak * 0.46
  )
    return;
  const window = Math.min(52, Math.max(9, Math.round(Math.min(w, h) / 46)));

  const d = Math.max(1, Math.round(Math.min(w, h) / 580));
  const delta = (peak * (2 * d + 1) ** 2) / (2 * window + 1) ** 2;
  const s = new Int32Array(r.length),
    blur = new Int32Array(r.length);
  for (let i = 0; i < r.length; i++) {
    const j = 4 * i;
    r[i] = sign * (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29);
    if (rgba[j + 3] < 255) return;
  }
  for (let y = 0; y < h; y++) {
    let z = 0;
    const k = y * w;
    for (let i = -d; i < w; i++) {
      if (i + d < w) z += r[k + i + d];
      if (i > d) z -= r[k + i - d - 1];
      if (i >= 0) s[k + i] = z;
    }
  }
  for (let x = 0; x < w; x++) {
    let z = 0;
    for (let i = -d; i < h; i++) {
      if (i + d < h) z += s[(i + d) * w + x];
      if (i > d) z -= s[(i - d - 1) * w + x];
      if (i >= 0) blur[i * w + x] = z;
    }
  }
  const out = new Uint8ClampedArray(w * h * 4).fill(255);
  let ink = 0;
  const jump = Math.max(3, Math.round(window * 0.35));
  const buf = new Int32Array(81);
  for (let y = d; y < h - d; y += jump) {
    for (let x = d; x < w - d; x += jump) {
      let i = 0;
      for (let j = y - 4 * jump; j <= y + 4 * jump; j += jump)
        if (j >= d && j < h - d)
          for (let t = x - 4 * jump; t <= x + 4 * jump; t += jump)
            if (t >= d && t < w - d) buf[i++] = blur[j * w + t];
      const a = buf.subarray(0, i);
      a.sort();
      const base = a[Math.floor(i * 0.23)],
        hi = a[Math.floor(i * 0.93)];
      const cut = Math.max(delta * fraction, 0.45 * (hi - base));
      for (let j = y; j < Math.min(y + jump, h - d); j++)
        for (let t = x; t < Math.min(x + jump, w - d); t++) {
          if (blur[j * w + t] - base > cut) {
            const k = (j * w + t) * 4;
            out[k] = out[k + 1] = out[k + 2] = 0;
            ink++;
          }
        }
    }
  }
  if (ink < r.length * 0.011 || ink > r.length * 0.19) return;
  return out;
}
export function faintFallback(result, rgba, w, h, recognize) {
  if (result.text.length >= 36) return result;
  const enhanced = holdMask(rgba, w, h, 0.62);
  if (!enhanced) return result;
  const alt = recognize(enhanced, w, h);
  const cells = alt.lines.flatMap((l) => l.characters);
  if (alt.lines.length < 3 || cells.length < Math.max(40, result.text.length * 1.8)) return result;
  const confidence = cells.reduce((s, c) => s + c.confidence, 0) / cells.length;
  return confidence > 0.49 && alt.lines.filter((l) => l.characters.length >= 6).length >= 3
    ? alt
    : result;
}
