// A desk edge should separate two broad regions, not just two sides of
// a stroke. Fit the same edge across independent transects of the page.
// All contrasts are ratios of differences. A photographic negative swaps
// the sign of the reference and of the detected steps simultaneously.
function boundary(w, h, lum) {
  const d = Math.max(2, Math.round(w / 192)),
    pairs = [];
  const select = (x, y) => {
    const a = [];
    for (let i = 0; i < 5; i++) a.push(lum(x + i * d, y));
    return a.sort((a, b) => a - b)[2];
  };
  for (let j = 0; j < 41; j++) {
    const y = Math.floor(((j + 3) * h) / 47);
    const center = [];
    for (let i = 0; i < 15; i++) center.push(lum(Math.floor(w * (0.3 + i / 35)), y));
    center.sort((a, b) => a - b);
    const base = center[7],
      outer = select(0, y),
      step = base - outer;
    if (!step || Math.abs(step) * 5 < center[13] - center[1]) continue;
    let best,
      weight = 0;
    for (let x = 3 * d; x < 0.265 * w; x += d) {
      const a = select(Math.max(0, x - 5 * d), y),
        b = select(x + d, y);
      const score = (b - a) / step;
      if (score < 0.42 || Math.abs(b - base) * 1.65 > Math.abs(step)) continue;
      const quality = score / (1 + Math.abs((b - base) / step));
      if (quality > weight) {
        weight = quality;
        best = { x, y, step };
      }
    }
    if (best) pairs.push(best);
  }
  if (pairs.length < 22) return;
  let best = [];
  for (const a of pairs)
    for (const b of pairs) {
      if (b.y - a.y < h * 0.29) continue;
      const k = (b.x - a.x) / (b.y - a.y);
      if (Math.abs(k) > 0.17) continue;
      const support = pairs.filter(
        (q) => q.step * a.step > 0 && Math.abs(q.x - a.x - k * (q.y - a.y)) < 2.75 * d,
      );
      if (support.length > best.length) best = support;
    }
  if (best.length < 22) return;
  const avg = (f) => best.reduce((s, r) => s + f(r), 0) / best.length;
  const x = avg((r) => r.x),
    y = avg((r) => r.y);
  const slope = avg((r) => (r.x - x) * (r.y - y)) / avg((r) => (r.y - y) ** 2);
  if (!Number.isFinite(slope)) return;
  return { x, y, slope, step: avg((r) => r.step), n: best.length, d };
}
export function paperEdges(rgba, w, h) {
  if (Math.min(w, h) < 390 || w * h > 6500000 || w * h * 4 !== rgba.length) return [];
  for (let k = 3; k < rgba.length; k += 4) if (rgba[k] !== 255) return [];
  const L = (x, y) => {
    const k = 4 * (x + w * y);
    return rgba[k] * 77 + rgba[k + 1] * 150 + rgba[k + 2] * 29;
  };
  // Require a clear step compared with the contrast inside the page.
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 0; i < 57; i++)
    for (let j = 0; j < 63; j++) {
      const v = L(
        Math.floor(w * (0.22 + (0.56 * i) / 56)),
        Math.floor(h * (0.13 + (0.74 * j) / 62)),
      );
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  const found = [];
  for (const right of [false, true]) {
    const edge = boundary(w, h, (x, y) => L(right ? w - 1 - x : x, y));
    if (edge && Math.abs(edge.step) * 100 > 30 * (hi - lo)) found.push({ ...edge, right });
  }
  return found;
}
export function cleanPaper(rgba, w, h, edges = paperEdges(rgba, w, h)) {
  if (!edges.length) return rgba;
  // Keep coordinates stable. Extend a paper pixel from just inside the
  // fitted line, using the median luminance to avoid copying a stroke.
  const pixels = new Uint8Array(rgba);
  for (const { x, y, slope, right, d } of edges) {
    for (let j = 0; j < h; j++) {
      const end = Math.max(
        0,
        Math.min(Math.floor(w * 0.28), Math.round(x + slope * (j - y) + 3.4 * d)),
      );
      const pos = (t) => 4 * (j * w + (right ? w - 1 - t : t));
      const sample = [];
      for (let i = 0; i < 9; i++) {
        const k = pos(end + i * d);
        if (rgba[k + 3] !== 255) return rgba;
        sample.push(k);
      }
      const l = (k) => rgba[k] * 77 + rgba[k + 1] * 150 + rgba[k + 2] * 29;
      sample.sort((a, b) => l(a) - l(b));
      const src = sample[4];
      for (let i = 0; i < end; i++) {
        const dst = pos(i);
        if (rgba[dst + 3] !== 255) return rgba;
        for (let c = 0; c < 3; c++) pixels[dst + c] = rgba[src + c];
      }
    }
  }
  return pixels;
}

// Use the page edge as a veto only where a predicted center is outside.
// Avoid replacing a good whole page with a confident short fragment.
export function trimPage(result, rgba, w, h, readAgain) {
  if (!result.lines.length) return result;
  const edges = paperEdges(rgba, w, h);
  if (!edges.length) return result;
  function beyond({ box: b }) {
    const u = b.x + b.width * 0.5,
      v = b.y + b.height * 0.5;
    return edges.some((e) => (e.right ? w - u : u) < e.x + e.slope * (v - e.y) + 1.7 * e.d);
  }
  let discarded = 0;
  const lines = [];
  for (const row of result.lines) {
    const characters = row.characters.filter((c) => !beyond(c));
    discarded += row.characters.length - characters.length;
    if (characters.length) lines.push({ characters, text: characters.map((c) => c.text).join('') });
  }
  if (!discarded) return result;
  const keep = lines.flatMap((l) => l.characters);
  if (!keep.length || discarded > keep.length * 0.55) return result;
  if (readAgain) {
    const pixels = cleanPaper(rgba, w, h, edges);
    if (pixels !== rgba) {
      const retry = readAgain(pixels, w, h);
      const alt = retry.lines.flatMap((l) => l.characters);
      const mean = (cells) => cells.reduce((s, c) => s + c.confidence, 0) / cells.length;
      if (
        retry.vertical === result.vertical &&
        alt.length >= keep.length * 0.92 &&
        alt.length <= keep.length * 1.48 &&
        mean(alt) + 0.18 * Math.log(alt.length / keep.length) > mean(keep) + 0.008
      )
        return retry;
    }
  }
  return { ...result, lines, text: lines.map((l) => l.text).join('\n') };
}
