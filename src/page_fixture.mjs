import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

// Supply a local copy of Tomoe's all.tdic. Only the RGBA pixels produced by
// generate() cross the boundary into the page recognizer.
export async function loadGlyphs(path) {
  const txt = await readFile(path, 'utf8');
  assert.equal(
    createHash('sha256').update(txt).digest('hex'),
    '41d50c6ae4df24bac0c53f9ddc8a3d1eb96e436c4ab544b8c5b9b61dc267e8f4',
  );
  return new Map(
    txt
      .trim()
      .split(/\r?\n\r?\n/)
      .map((block) => {
        const [ch, , ...strokes] = block.split(/\r?\n/);
        return [
          ch,
          strokes.map((s) => Array.from(s.matchAll(/\((-?\d+) (-?\d+)\)/g), (m) => [+m[1], +m[2]])),
        ];
      }),
  );
}

export function generate(
  glyphs,
  lines,
  {
    size = 48,
    pitch = 53,
    leading = 70,
    tilt = 0,
    jitter = 0,
    width = 1100,
    height = 1556,
    weight = 2.6,
  } = {},
) {
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  let seed = 7;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32 - 0.5;
  };
  for (const [j, line] of lines.entries()) {
    for (const [i, ch] of Array.from(line).entries()) {
      const x = 80 + i * pitch + rand() * jitter * size,
        y = 90 + j * leading + rand() * jitter * size;
      const strokes = glyphs.get(ch);
      assert.ok(strokes, 'Missing stroke data: ' + ch);
      const scale = (size / 320) * (1 + rand() * jitter);
      for (const pts of strokes)
        for (let p = 1; p < pts.length; p++) {
          const [x0, y0] = pts[p - 1],
            [x1, y1] = pts[p];
          const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * scale * 2) || 1;
          for (let k = 0; k <= n; k++) {
            const a = (x0 + ((x1 - x0) * k) / n) * scale + x,
              b = (y0 + ((y1 - y0) * k) / n) * scale + y + (a - width / 2) * tilt;
            for (let l = Math.floor(b - weight); l <= b + weight; l++)
              for (let r = Math.floor(a - weight); r <= a + weight; r++) {
                if ((l - b) ** 2 + (r - a) ** 2 > (weight * weight) / 4) continue;
                const t = (l * width + r) * 4;
                rgba[t] = rgba[t + 1] = rgba[t + 2] = 24;
              }
          }
        }
    }
  }
  return { rgba, width, height };
}
export function distance(s, t) {
  const a = Array.from(s),
    b = Array.from(t);
  let cost = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const x of a) {
    const next = [cost[0] + 1];
    for (let i = 0; i < b.length; i++) {
      next.push(Math.min(next[i] + 1, cost[i + 1] + 1, cost[i] + Number(x !== b[i])));
    }
    cost = next;
  }
  return cost[b.length];
}
