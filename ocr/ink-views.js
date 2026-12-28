import { normalize } from '../web/image.js';

// A second, lighter view separates close strokes after downsampling.
// Blending logits keeps the primary view available for very thin writing.
export function thinView(big) {
  const mask = new Uint8Array(64 * 64);
  let original = 0,
    remaining = 0;
  for (let i = 65; i < 4031; i++)
    if (big[i] >= 112) {
      original++;
      if (Math.min(big[i - 1], big[i + 1], big[i - 64], big[i + 64]) >= 112) {
        remaining++;
        mask[i] = 255;
      }
    }
  if (remaining < original * 0.3) return null;
  return normalize(mask, 64, 64);
}
