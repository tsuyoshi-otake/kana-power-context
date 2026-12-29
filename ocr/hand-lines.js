import { handInk } from './hand-lines-ink.js';

const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

// View a page along each writing axis. Only the positions of the glyphs
// change; the ink is never read upside down or sideways.
function along(c, vertical) {
  return vertical ? c.y : c.x;
}
function across(c, vertical) {
  return vertical ? c.x : c.y;
}
function project(page, anchors, vertical) {
  const S = page.scale,
    side = Math.max(page.w, page.h);
  const step = Math.max(S / 10, side / 16384),
    pad = Math.ceil(side * 0.28) + 8 + Math.ceil((side * 0.14) / step) * step,
    len = Math.ceil(((vertical ? page.w : page.h) + 2 * pad) / step) + 3;
  const f = new Float64Array(len),
    buffer = new Float64Array(len);
  const sample = anchors.map((c) => [
    (across(c, vertical) + pad) / step,
    along(c, vertical) / step,
    Math.min(Math.sqrt(c.area), S * 0.6),
  ]);
  function accumulator(slope) {
    f.fill(0);
    for (const [v, u, m] of sample) {
      const z = v - u * slope,
        i = z | 0;
      f[i] += m * (i + 1 - z);
      f[i + 1] += m * (z - i);
    }
    // Two passes of a short moving average give a triangular row profile.

    for (let k = 0; k < 2; k++) {
      const a = k ? buffer : f,
        out = k ? f : buffer,
        offset = 2 - k;
      let z = 0;
      for (let i = 0; i < len + offset; i++) {
        if (i >= 4) z -= a[i - 4];
        if (i < len) z += a[i];
        if (i >= offset) out[i - offset] = z / 4;
      }
    }
    let g = 0;
    for (let i = 0; i < len; i++) g += f[i] * f[i];
    return g;
  }
  let best = 0,
    slope = 0;
  const consider = (x, floor = 0) => {
    const g = accumulator(x);
    if (g > best && g > floor) {
      slope = x;
      best = g;
    }
  };
  for (let k = -20; k <= 20; k++) consider(0.01 * k);
  // Try wider angles only when a steeper line clearly explains more
  // of the projected ink. This avoids picking diagonals in square grids.
  const floor = best * 1.08;
  for (let k = 22; k <= 40; k += 2) {
    consider(k * 0.01, floor);
    consider(-k * 0.01, floor);
  }
  const initial = slope;
  for (let k = -4; k <= 4; k++) consider(initial + 0.002 * k);
  accumulator(slope);
  const peaks = [];
  for (let i = 1; i + 1 < len; i++) {
    if (f[i] >= f[i - 1] && f[i] > f[i + 1] && f[i] > 0.01) peaks.push(i);
  }
  peaks.sort((i, j) => f[j] - f[i]);
  const accepted = [];
  for (const i of peaks) {
    if (accepted.length >= 160 || f[i] < f[peaks[0]] * 0.027) break;
    let omit = false;
    for (const j of accepted) {
      const d = Math.abs(i - j);
      if (d < 6.5) {
        omit = true;
        break;
      }
      if (d > 17) continue;
      let min = f[i];
      for (let k = Math.min(i, j); k <= Math.max(i, j); k++) min = Math.min(min, f[k]);
      if (min > 0.9 * f[i]) {
        omit = true;
        break;
      }
    }
    if (!omit) accepted.push(i);
  }
  const rows = accepted.map((i) => ({ m: slope, b: i * step - pad }));
  return { score: best, vertical, rows, slope };
}

function cluster(items, rows, S, vertical, amount) {
  for (const row of rows) row.glyphs = [];
  for (const c of items) {
    const u = along(c, vertical),
      v = across(c, vertical);
    let best = amount * S,
      nearest;
    for (const row of rows) {
      const d = Math.abs(v - row.m * u - row.b);
      if (d < best) {
        nearest = row;
        best = d;
      }
    }
    if (nearest) nearest.glyphs.push(c);
  }
}

function regress(row, vertical, slope, S) {
  let n = 0,
    x = 0,
    y = 0,
    xx = 0,
    xy = 0;
  for (const c of row.glyphs) {
    const u = along(c, vertical),
      v = across(c, vertical);
    const m = Math.min(c.area, S * S * 0.38);
    n += m;
    x += u * m;
    y += v * m;
    xx += u * u * m;
    xy += u * v * m;
  }
  if (!n) return;
  const prior = S * S * 2 * n;
  row.m = clamp(
    (xy - (x * y) / n + prior * slope) / (xx - (x * x) / n + prior),
    slope - 0.105,
    slope + 0.105,
  );
  row.b = (y - row.m * x) / n;
}

function rowExtent(row, S, vertical) {
  const glyphs = row.glyphs;
  glyphs.sort((a, b) => along(a, vertical) - along(b, vertical));
  let l = 0,
    mass = 0,
    peak = 0,
    first,
    last;
  for (let i = 0; i < glyphs.length; i++) {
    if (i && along(glyphs[i], vertical) - along(glyphs[i - 1], vertical) > 4.8 * S) {
      l = i;
      mass = 0;
    }
    mass += Math.sqrt(glyphs[i].area);
    if (mass > peak) {
      first = l;
      last = i;
      peak = mass;
    }
  }
  if (!peak) return false;
  row.min = along(glyphs[first], vertical);
  row.max = along(glyphs[last], vertical);
  row.n = last - first + 1;
  const m = glyphs.slice(first, last + 1);
  row.core = m.filter((x) => (vertical ? x.cw : x.ch) > 0.36 * S).length;
  row.center = (row.min + row.max) / 2;
  row.cross = row.center * row.m + row.b;
  row.width = (row.max - row.min) / S;
  row.density = m.reduce((v, x) => v + x.area, 0) / ((row.width + 0.75) * S * S);
  return true;
}

// Copy each connected component as a unit. Shearing along a line removes
// page skew while leaving thin strokes connected.
function extract(page, row, vertical, limit, edge) {
  const { scale: S, points, w } = page;
  // Include thin kana and dashes at either end, even when no individual
  // stroke was thick enough to seed a line. Exclude isolated specks.
  let begin = row.min,
    end = row.max;
  for (let j = 0; j < 2; j++) {
    for (const c of row.glyphs) {
      const u = along(c, vertical);
      if (
        c.area < 0.022 * S * S ||
        c.size < 0.4 * S ||
        Math.abs(across(c, vertical) - row.b - row.m * u) > 0.43 * S
      )
        continue;
      if (c.area < 0.076 * S * S && Math.abs(across(c, vertical) - row.b - row.m * u) > 0.26 * S)
        continue;
      const reach =
        c.area > 0.045 * S * S &&
        c.size > 0.72 * S &&
        Math.abs(across(c, vertical) - row.b - row.m * u) < 0.25 * S
          ? 2 * S
          : 1.32 * S;
      if (u >= begin - reach && u <= end + reach && (!row.trimStart || u >= row.min - 0.6 * S)) {
        begin = Math.min(begin, u);
        end = Math.max(end, u);
      }
    }
  }
  const pieces = row.glyphs.filter((c) => {
    const u = along(c, vertical),
      distance = Math.max(begin - u, u - end);
    return (
      distance < 0.66 * S || (distance < 1.18 * S && c.area >= (u > end ? 0.01 : 0.016) * S * S)
    );
  });
  if (edge && binding(row, S, vertical, pieces)) return null;
  // A compact separated mark ahead of an item can warp the first
  // character box when it is normalized to the size of a full glyph.
  if (pieces.length >= 5 && row.width > 4) {
    const start = vertical ? 't' : 'l';
    const stop = vertical ? 'b' : 'r';
    const first = pieces.reduce((a, c) => (a[start] < c[start] ? a : c));
    if (
      first.size < S * 0.4 &&
      first.area >= first.cw * first.ch * 0.6 &&
      Math.min(first.cw, first.ch) >= first.size * 0.56 &&
      Math.abs(across(first, vertical) - row.b - row.m * along(first, vertical)) < S * 0.31 &&
      pieces.every((c) => c === first || c[start] > first[stop] + S * 0.25)
    )
      pieces.splice(pieces.indexOf(first), 1);
  }
  let l = Infinity,
    r = -Infinity,
    t = Infinity,
    b = -Infinity;

  for (const c of pieces)
    for (let i = c.start; i < c.end; i++) {
      const z = points[i],
        x = z % w,
        y = (z / w) | 0;
      const u = vertical ? y : x,
        v = (vertical ? x : y) - Math.round(row.m * u);
      l = Math.min(l, u);
      r = Math.max(r, u);
      t = Math.min(t, v);
      b = Math.max(b, v);
    }
  if (!Number.isFinite(l)) return null;
  const width = vertical ? b - t + 1 : r - l + 1,
    height = vertical ? r - l + 1 : b - t + 1;
  if (width * height > limit) return null;
  const ink = new Uint8Array(width * height);
  for (const c of pieces)
    for (let i = c.start; i < c.end; i++) {
      const z = points[i],
        x = z % w,
        y = (z / w) | 0;
      const u = vertical ? y : x,
        v = (vertical ? x : y) - Math.round(row.m * u);
      const a = u - l,
        d = v - t;
      ink[vertical ? a * width + d : d * width + a] = 255;
    }
  return { w: width, h: height, ink, scale: S, vertical, origin: l, cross: t, slope: row.m };
}

// A regular row of dense, nearly square marks at the outside of a
// notebook can be binding holes. Require uniform spacing and line
// alignment as well as shape; most repeated characters are hollow.
function binding(row, S, vertical, pieces) {
  if (row.width < 3 || row.density < 0.17) return false;
  const blobs = pieces
    .filter(
      (c) =>
        c.size > 0.5 * S &&
        c.size < 1.45 * S &&
        Math.min(c.ch, c.cw) > 0.6 * c.size &&
        c.area > c.ch * c.cw * 0.55,
    )
    .sort((a, b) => along(a, vertical) - along(b, vertical));
  if (blobs.length < Math.max(5, row.n * 0.7)) return false;
  const first = along(blobs[0], vertical);
  const step = (along(blobs[blobs.length - 1], vertical) - first) / (blobs.length - 1);
  return (
    step > S &&
    step < 4 * S &&
    blobs.every((c, i) => {
      const u = along(c, vertical);
      return (
        Math.abs(u - first - i * step) < step * 0.13 &&
        Math.abs(across(c, vertical) - row.m * u - row.b) < 0.13 * S &&
        Math.abs(c.size - blobs[0].size) < 0.25 * S
      );
    })
  );
}

export function handLines(rgba, w, h) {
  return groupHandLines(handInk(rgba, w, h));
}

export function groupHandLines(page) {
  const { w, h, scale: S } = page;
  const all = page.items.filter(
    (c) =>
      ((c.l > S * 0.1 && c.t > S * 0.1 && c.r < w - S * 0.1 - 1 && c.b < h - S * 0.1 - 1) ||
        c.size < S * 1.15) &&
      c.size < 3.2 * S &&
      (c.size < 1.06 * S || Math.min(c.cw, c.ch) > 0.135 * c.size) &&
      c.area >= Math.max(3, S * S * 0.0015),
  );
  const main = all.filter(
    (c) =>
      c.size > 0.3 * S &&
      c.area > S * S * 0.012 &&
      c.area < c.cw * c.ch * 0.76 &&
      Math.min(c.cw, c.ch) > S * 0.125 &&
      Math.min(c.cw, c.ch) > 0.19 * c.size,
  );
  if (!main.length) return { vertical: false, lines: [] };
  const a = project(page, main, false),
    b = project(page, main, true);
  const { vertical, rows, slope } = b.score > a.score ? b : a;
  // Diffuse noise can have thousands of apparently valid components but
  // little preference for either reading direction.
  if (main.length > 500 && Math.max(a.score, b.score) < 1.1 * Math.min(a.score, b.score))
    return { vertical: false, lines: [] };
  for (let j = 0; j < 3; j++) {
    cluster(main, rows, S, vertical, 0.74);
    for (const row of rows) regress(row, vertical, slope, S);
  }
  const mid = (vertical ? h : w) / 2,
    keep = rows.filter((row) => rowExtent(row, S, vertical));
  const largest = Math.max(...keep.map((r) => r.n));
  const selected = keep.filter((r) => {
    if (!r.core || r.cross < S * 0.72 || r.cross > (vertical ? w : h) - S * 0.72) return false;
    if (r.density < 0.045 || r.density > 0.35 || r.core < r.width * 0.34) return false;
    if (
      r.n < largest * 0.3 &&
      !keep.some((t) => t !== r && t.n >= largest * 0.3 && Math.abs(r.cross - t.cross) < 4 * S)
    ) {
      if (
        !keep.some(
          (t) =>
            t !== r &&
            t.n >= 2 &&
            t.n <= r.n * 2 &&
            Math.abs(r.cross - t.cross) < 2.6 * S &&
            Math.abs(r.min - t.min) < S &&
            r.width < 2 &&
            t.width < 2,
        )
      )
        return false;
    }
    if (r.n >= 3) return r.core > 2 || r.width < 2.5;
    if (r.n < 2 || r.width > 2.6 || r.density > 0.29) return false;
    return keep.some((t) => t !== r && t.n >= 3 && Math.abs(r.cross - t.cross) < 3.5 * S);
  });
  selected.sort((a, b) => (a.b - b.b + (a.m - b.m) * mid) * (vertical ? -1 : 1));
  // A common left or top margin is strong evidence against a stray
  // cluster further outside, e.g. the binding of a notebook.
  const starts = selected.map((r) => r.min).sort((a, b) => a - b);
  const typical = starts[Math.floor(starts.length / 2)];
  if (starts.filter((x) => Math.abs(x - typical) < 1.5 * S).length >= 3) {
    for (const r of selected) {
      if (r.min < typical - 1.25 * S && r.max > typical + 2 * S) {
        const first = r.glyphs.find((c) => along(c, vertical) >= typical - S);
        if (first && along(first, vertical) < typical + 0.75 * S) {
          r.min = along(first, vertical);
          r.trimStart = true;
        }
      }
    }
  }
  for (const row of selected) {
    const anchors = row.glyphs.filter((c) => along(c, vertical) <= row.max);
    for (let i = anchors.length - 1; i > 0; i--) {
      const current = along(anchors[i], vertical),
        previous = along(anchors[i - 1], vertical);
      if (current <= (vertical ? h : w) - 2 * S) break;
      if (current - previous > 2 * S) {
        row.max = previous;
        break;
      }
    }
  }
  cluster(all, selected, S, vertical, 0.74);
  const lines = [];
  let limit = 4 * w * h;
  for (const row of selected) {
    const edge =
      selected.length >= 3 && (row === selected[0] || row === selected[selected.length - 1]);
    const line = extract(page, row, vertical, limit, edge);
    if (line) {
      lines.push(line);
      limit -= line.ink.length;
    }
  }
  return { vertical, lines };
}
