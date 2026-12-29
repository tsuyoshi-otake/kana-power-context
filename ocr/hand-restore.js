import { paperResiduals } from './contrast.js';
import { handInk } from './hand-lines-ink.js';
import { groupHandLines } from './hand-lines.js';

// Normalize locally so a faint pencil stroke near a dark binding is still visible.
// Centering and division by the signed global extremum cancel an invertible
// brightness change before the network observes the paper.
export function normalizedPaper(rgba, w, h) {
  const { residuals, pivot } = paperResiduals(rgba, w, h);
  if (!pivot) return null;
  const stride = w + 1,
    energy = new Float64Array(stride * (h + 1));
  for (let y = 0, i = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < w; x++, i++) {
      const r = residuals[i] / pivot;
      sum += r * r;
      energy[(y + 1) * stride + x + 1] = energy[y * stride + x + 1] + sum;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    const a = Math.max(0, y - 16),
      b = Math.min(h, y + 17);
    for (let x = 0; x < w; x++, i++) {
      const l = Math.max(0, x - 16),
        r = Math.min(w, x + 17);
      const s =
        energy[b * stride + r] -
        energy[b * stride + l] -
        energy[a * stride + r] +
        energy[a * stride + l];
      const q = residuals[i] / pivot / Math.sqrt(Math.max(0, s) / ((b - a) * (r - l)) + 0.027 ** 2);
      out[i] = Math.max(-6, Math.min(6, q));
    }
  }
  return out;
}
export function extractRecovered(rgba, w, h, scores, threshold = 0) {
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) if (scores[i] > threshold) ink[i] = 255;
  const page = handInk(rgba, w, h, ink);
  return groupHandLines(page);
}
