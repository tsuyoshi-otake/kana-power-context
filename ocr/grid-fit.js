import { paperMask } from './contrast.js';

// Follow the midpoints of short dark runs across successive scan lines.
// A narrow gap is allowed where another rule crosses the one being traced.
export function tracks(ink, w, h, vertical = false) {
  const n = vertical ? h : w,
    m = vertical ? w : h,
    s = Math.min(w, h);
  const limit = Math.max(5, s / 120),
    gap = Math.max(5, s / 110),
    span = Math.max(20, s * 0.024);
  let active = [];
  const result = [];
  // Enough room to bridge a crossing without consulting every active pen
  // stroke in the entire image for each run.
  const reach = Math.ceil(1.15 + (gap + 1) * 0.43);
  const buckets = Array.from({ length: 3 + Math.ceil(m / reach) }, () => []);
  function finish(c) {
    if (c.r - c.l < span || c.count < (c.r - c.l) * 0.7) return;
    const ratio = c.sx / c.count,
      mid = c.sy / c.count;
    const slope = (c.sxy - ratio * c.sy) / (c.sxx - ratio * c.sx);
    result.push({ l: c.l, r: c.r, a: slope, b: mid - slope * ratio, w: c.width / c.count });
  }
  for (let i = 0; i < n; i++) {
    for (const bucket of buckets) bucket.length = 0;
    for (const c of active) buckets[1 + Math.floor(c.y / reach)].push(c);
    for (let j = 0; j < m; ) {
      if (!ink[vertical ? j + w * i : i + j * w]) {
        j++;
        continue;
      }
      const t = j;
      while (j < m && ink[vertical ? j + w * i : i + j * w]) j++;
      if (j - t > limit) continue;
      const y = (t + j - 1) / 2,
        k = j - t,
        near = Math.floor(y / reach);
      let best = Infinity,
        current;
      for (let u = near; u <= near + 2; u++)
        for (const entry of buckets[u]) {
          const skip = i - entry.r;
          if (skip < 1) continue;
          const d = Math.abs(y - (entry.y + entry.a * skip));
          if (d < best && d <= 1.15 + skip * 0.18) {
            best = d;
            current = entry;
          }
        }
      if (!current) {
        current = { l: i, r: i, sx: 0, sy: 0, sxx: 0, sxy: 0, a: 0, count: 0, width: 0 };
        active.push(current);
      }
      const c = current;
      c.r = i;
      c.y = y;
      c.sx += i;
      c.sy += y;
      c.sxx += i * i;
      c.sxy += i * y;
      c.width += k;
      c.count++;
      if (c.count > 3)
        c.a = Math.max(
          -0.25,
          Math.min(0.25, (c.sxy * c.count - c.sx * c.sy) / (c.sxx * c.count - c.sx * c.sx)),
        );
    }
    active = active.filter((c) => {
      if (c.r + gap >= i) return true;
      finish(c);
      return false;
    });
    if (result.length > 12000) return [];
  }
  active.forEach(finish);
  return result;
}

// Each family of parallel paper lines forms a pencil in the photo.
// Fit the slope as a function of the intercept measured at the image
// center. Long lines determine the perspective; short text stems cannot.
function pencil(lines, w, h) {
  const cx = (w - 1) / 2,
    cy = (h - 1) / 2;
  let samples = lines
    .filter((l) => l.r - l.l >= Math.max(24, w * 0.095) && Math.abs(l.a) < 0.28)
    .map(({ a, b, l, r }) => ({ a, x: a * cx + b - cy, weight: (r - l) ** 2 }));
  if (samples.length < 2) return null;
  samples.sort((a, b) => a.a - b.a);
  let count = samples.reduce((c, p) => c + p.weight, 0) / 2;
  const median = samples.find((p) => (count -= p.weight) <= 0).a;
  samples = samples.filter((p) => Math.abs(median - p.a) < 0.065);
  let m = median,
    k = 0;
  for (let i = 0; i < 3 && samples.length > 1; i++) {
    let sw = 0,
      sx = 0,
      sxx = 0,
      sy = 0,
      sxy = 0;
    for (const { a, x, weight } of samples) {
      sw += weight;
      sx += weight * x;
      sxx += weight * x * x;
      sy += weight * a;
      sxy += weight * x * a;
    }
    if (sxx * sw - sx * sx > (sw * h * 0.08) ** 2) k = (sw * sxy - sx * sy) / (sxx * sw - sx * sx);
    if (Math.abs(k) * w > 0.26) k = 0;
    m = (sy - k * sx) / sw;
    samples = samples.filter((p) => Math.abs(m + k * p.x - p.a) < 0.012);
  }
  if (Math.abs(k) * h < 0.003) k = 0;
  if (!k && Math.abs(m) * w < 1) m = 0;
  return { m, k };
}

export function rectify(rgba, w, h) {
  const rough = paperMask(rgba, w, h, 62);
  const H = pencil(tracks(rough, w, h), w, h);
  if (!H) return null;
  const V = pencil(tracks(rough, w, h, true), h, w);
  if (!V) return null;
  const cx = (w - 1) / 2,
    cy = (h - 1) / 2;
  function source(x, y) {
    x -= cx;
    y -= cy;
    const a = H.m + H.k * y,
      c = V.m + V.k * x;
    const u = (x + c * y) / (1 - c * a),
      v = y + a * u;
    return [u + cx, v + cy];
  }
  function originalBox({ x, y, width, height }) {
    const pts = [
      source(x, y),
      source(x + width, y),
      source(x, y + height),
      source(x + width, y + height),
    ];
    const xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    const l = Math.max(0, Math.min(w - 1, Math.floor(Math.min(...xs)))),
      t = Math.max(0, Math.min(h - 1, Math.floor(Math.min(...ys))));
    return {
      x: l,
      y: t,
      width: Math.max(1, Math.min(w, Math.ceil(Math.max(...xs))) - l),
      height: Math.max(1, Math.min(h, Math.ceil(Math.max(...ys))) - t),
    };
  }
  const mono = new Uint8Array(w * h);
  for (let i = 0; i < mono.length; i++) {
    const lum = (77 * rgba[4 * i] + 150 * rgba[4 * i + 1] + 29 * rgba[4 * i + 2]) / 256;
    mono[i] = Math.round(255 - ((255 - lum) * rgba[4 * i + 3]) / 255);
  }
  const pixel = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const [sx, sy] = source(x, y);
      const ix = Math.max(0, Math.min(w - 2, Math.floor(sx))),
        iy = Math.max(0, Math.min(h - 2, Math.floor(sy)));
      const dx = Math.max(0, Math.min(1, sx - ix)),
        dy = Math.max(0, Math.min(1, sy - iy));
      const p = ix + iy * w;
      const v =
        (1 - dy) * ((1 - dx) * mono[p] + dx * mono[p + 1]) +
        dy * ((1 - dx) * mono[p + w] + dx * mono[p + w + 1]);
      pixel[i] = pixel[i + 1] = pixel[i + 2] = v;
      pixel[i + 3] = 255;
    }
  const ink = paperMask(pixel, w, h, 72);
  recoverShadows(pixel, ink, w, h);
  return { ink, w, h, originalBox, rules: paperMask(pixel, w, h, 34) };
}

// Faint marks in a shadow can be well below the global contrast. Compare
// tile ranges to the strongest range on this page, independent of polarity.
function recoverShadows(pixel, ink, w, h) {
  const size = Math.max(32, Math.round(Math.min(w, h) / 12));
  const tiles = [];
  let maxRange = 0;
  for (let y = 0; y < h; y += size)
    for (let x = 0; x < w; x += size) {
      const bottom = Math.min(h, y + size),
        right = Math.min(w, x + size);
      let low = 255,
        high = 0,
        count = 0;
      for (let i = y; i < bottom; i++)
        for (let j = x; j < right; j++) {
          const pos = i * w + j;
          const v = pixel[pos * 4];
          low = Math.min(low, v);
          high = Math.max(high, v);
          count += Number(ink[pos] > 0);
        }
      maxRange = Math.max(maxRange, high - low);
      if (count > 10 && x > 0 && y > 0 && right < w && bottom < h)
        tiles.push({ x, y, right, bottom, range: high - low });
    }
  let soft;
  for (const { x, y, right, bottom, range } of tiles) {
    if (range > 0.77 * maxRange) continue;
    soft ??= paperMask(pixel, w, h, 56);
    for (let i = y; i < bottom; i++) ink.set(soft.subarray(i * w + x, i * w + right), i * w + x);
  }
}
