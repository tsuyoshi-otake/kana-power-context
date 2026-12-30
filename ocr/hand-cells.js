import { positionMap } from './hand-position.js';
// Advance along the line on axis u. A vertical column is traversed from
// top to bottom; boxes always index the original, upright bitmap.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function histogramAt(hist, fraction, count) {
  let need = fraction * count;
  for (let i = 0; i < hist.length; i++) if ((need -= hist[i]) <= 0) return i;
  return hist.length - 1;
}

export function project({ ink, w, h, vertical }) {
  const width = vertical ? h : w;
  const height = vertical ? w : h;
  const across = new Uint32Array(height);
  const cols = new Uint32Array(width);
  const bridge = new Uint32Array(width);
  const top = new Uint32Array(width).fill(height);
  const bottom = new Uint32Array(width);
  const strokes = new Uint32Array(width + 1);
  let count = 0,
    runs = 0;
  for (let v = 0; v < height; v++) {
    let length = 0;
    for (let u = 0; u <= width; u++) {
      if (u < width && ink[vertical ? u * w + v : v * w + u]) {
        cols[u]++;
        across[v]++;
        count++;
        top[u] = Math.min(top[u], v);
        bottom[u] = v + 1;
        if (length++) bridge[u]++;
      } else if (length) {
        strokes[length]++;
        length = 0;
        runs++;
      }
    }
  }
  if (!count) return null;
  const t = histogramAt(across, 0.04, count);
  const b = histogramAt(across, 0.96, count) + 1;
  const side = Math.max(4, b - t);
  const thick = clamp(histogramAt(strokes, 0.45, runs), 1, side * 0.2);
  return { cols, bridge, top, bottom, side, middle: (b + t) / 2, thick };
}

// Contiguous columns can still comprise different letters. A minimum
// with few pixels actually connected across it is cheap to cut.
function fragments({ cols, bridge, side, thick }) {
  const spans = [];
  for (let i = 0; i < cols.length;) {
    if (!cols[i]) {
      i++;
      continue;
    }
    const start = i;
    while (cols[i]) i++;
    const end = i;
    const radius = Math.max(1, Math.round(side * 0.11));
    let a = start,
      penalty = 0;
    if (end - a > side * 0.55) {
      const weight = (u) =>
        u <= start ? Infinity : bridge[u] * 2 + Math.min(cols[u - 1], cols[u]);
      for (let u = start + radius; u < end - radius; u++) {
        const value = weight(u);
        if (end - start <= side * 0.89 && bridge[u]) continue;
        if (bridge[u] > 2.5 * thick || value > side * 0.52) continue;
        let cut = true;
        for (let j = 1; j <= radius; j++) {
          if (weight(u - j) < value || weight(u + j) <= value) {
            cut = false;
            break;
          }
        }
        if (!cut) continue;
        spans.push({ a, b: u, penalty });
        penalty = 0.3 + 0.45 * (bridge[u] / thick) + value / side;
        a = u;
      }
    }
    spans.push({ a, b: end, penalty });
  }
  return spans;
}

function asBox(vertical, a, b, t, d) {
  return vertical
    ? { x: t, y: a, width: d - t, height: b - a }
    : { x: a, y: t, width: b - a, height: d - t };
}

// A handwritten stop has a hollow centre. Verify both projections so
// the two detached strokes of a voicing mark do not count as a loop.
function markType({ ink, w }, { x, y, width, height }) {
  const base = y * w + x;
  function holes(rows, cols, dy, dx) {
    let count = 0;
    for (let j = 0; j < rows; j++) {
      let runs = 0,
        on = false;
      for (let i = 0; i < cols; i++) {
        const bit = !!ink[base + j * dy + i * dx];
        if (!on && bit) runs++;
        on = bit;
      }
      if (!runs) return -1;
      if (runs > 1) count++;
    }
    return count / rows;
  }
  const row = holes(height, width, w, 1);
  const col = holes(width, height, 1, w);
  if (row < 0 || col < 0) return;
  return Math.min(row, col) > 0.1 && row + col > 0.4 ? '。' : '、';
}

// The same scale estimate is shared by competing partitions. Wider white
// bands are typical of more carefully spaced script. Only let them shift
// the estimate a little: an unusually large word gap is not a new scale.
function expectedWidth(line, p, spans) {
  const gaps = [];
  for (let i = 1; i < spans.length; i++) {
    const size = spans[i].a - spans[i - 1].b;
    if (size) gaps.push(size);
  }
  let width = p.side * (line.vertical ? 1.14 : 0.99);
  if (gaps.length >= 4) {
    gaps.sort((a, b) => a - b);
    const gap = gaps[Math.floor(gaps.length * 0.6)] / p.side;
    width *= clamp(0.88 + 0.48 * gap, 0.89, 1.11);
  }
  if (line.scale > 0) width = width * 0.8 + 0.2 * clamp(line.scale, width * 0.8, width * 1.3);
  return width;
}

// A path is a sequence of non-overlapping ranges of consecutive
// fragments. Shape costs use the ink bounds, not the crop or margins.
function cleanEdge(edge, side, thick) {
  const { box, mark, area } = edge;
  if (
    area < Math.max(2, thick * thick * 0.45) ||
    (!mark && Math.max(box.width, box.height) < side * 0.2)
  )
    edge.box = null;
  else if (mark) box.mark = mark;
  return edge;
}

function partition(line, p, spans, nominal, spacing, collect) {
  const { cols, top, bottom, side, thick, middle } = p;
  const scale = nominal * clamp(spacing, 0.65, 1.4);
  const costs = [0],
    prev = [];
  for (let i = 0; i < spans.length; i++) {
    const end = spans[i].b;
    let best = Infinity,
      back;
    let t = Infinity,
      b = 0,
      inside = 0,
      area = 0;
    for (let j = i; j >= 0; j--) {
      const start = spans[j].a,
        width = end - start;
      if (j < i && width > scale * 1.72) break;
      for (let k = start; k < spans[j].b; k++) {
        t = Math.min(t, top[k]);
        b = Math.max(b, bottom[k]);
        area += cols[k];
      }
      const height = b - t;
      const gap = j ? start - spans[j - 1].b : scale;
      const far = i + 1 === spans.length || spans[i + 1].a - end > 0.26 * side;
      const low = ((b + t) * 0.5 - middle) / side;
      let mark;
      if (width < side * 0.48 && height < side * 0.48 && low > 0.08 && j) {
        const kind = markType(line, asBox(line.vertical, start, end, t, b));
        if (kind === '。' && low > 0.15) mark = kind;
        else if (
          kind === '、' &&
          width < side * 0.37 &&
          height < side * 0.38 &&
          (low > 0.19 || (far && gap > side * 0.16))
        )
          mark = kind;
      }
      function cost(size) {
        const local = clamp(height * 1.1, size * 0.63, size);
        const narrow = Math.max(0, 0.8 - width / local);
        const wide = Math.max(0, width / size - 1.03, width / local - 1.28);
        const cut = !j ? 0 : gap ? 0.82 * Math.exp((-gap * 13) / size) : spans[j].penalty;
        const space = Math.max(0, inside / size - 0.13) * 7;
        const shape = mark
          ? mark === '。'
            ? -0.63
            : far && gap > 0.06 * side
              ? -0.44
              : -0.08
          : 2.75 * narrow * narrow + 5.6 * wide * wide + 0.12;
        return shape + space + cut;
      }
      const value = costs[j] + cost(scale);
      if (collect || value < best) {
        const box = asBox(line.vertical, start, end, t, b);
        const edge = { from: j, to: i + 1, cost: cost(nominal), mark, area, box };
        if (collect) collect.push(cleanEdge({ ...edge, gap, low, side }, side, thick));
        if (value < best) {
          best = value;
          back = edge;
        }
      }
      inside = Math.max(inside, gap);
    }
    costs.push(best);
    prev.push(back);
  }
  const result = [];
  for (let i = spans.length; i > 0;) {
    const edge = prev[i - 1];
    result.push(cleanEdge(edge, side, thick));
    i = edge.from;
  }
  return result.reverse();
}

// A final comma or stop can overlap the previous character in projection,
// particularly at the right of a vertical column. If the strokes do not
// touch, isolate the corner component before looking for blank columns.
function endMark(line, p) {
  const { ink, w, vertical } = line;
  const { side, middle, cols, bottom } = p;
  let u = cols.length - 1;
  while (!cols[u]) u--;
  const v = bottom[u] - 1;
  const lower = middle + side * 0.1;
  if (v < lower || u < side) return;
  const at = (x, y) => (vertical ? x * w + y : y * w + x);
  const copy = new Uint8Array(ink);
  const stack = [u, v];
  copy[at(u, v)] = 0;
  let a = u,
    t = v,
    b = v + 1,
    area = 0;
  while (stack.length) {
    const y = stack.pop(),
      x = stack.pop();
    area++;
    a = Math.min(a, x);
    t = Math.min(t, y);
    b = Math.max(b, y + 1);
    if (t < lower || b - t > side * 0.56 || u + 1 - a > side * 0.55) return;
    for (let j = Math.max(0, y - 1); j < Math.min(vertical ? w : line.h, y + 2); j++) {
      for (let i = x - 1; i < Math.min(u + 1, x + 2); i++) {
        const k = at(i, j);
        if (copy[k]) {
          copy[k] = 0;
          stack.push(i, j);
        }
      }
    }
  }
  if (area < Math.max(3, p.thick * p.thick * 0.45)) return;
  const low = ((t + b) * 0.5 - middle) / side;
  if (low < 0.26) return;
  const box = asBox(vertical, a, u + 1, t, b);
  box.mark = markType(line, box);
  if (!box.mark) return;
  const rest = project({ ...line, ink: copy });
  if (!rest) return;
  let before = u;
  while (before >= 0 && !rest.cols[before]) before--;
  const gap = (a - before - 1) / side;
  if (gap < -0.23 || (gap < 0.05 && low < (box.mark === '。' ? 0.38 : 0.5))) return;
  if (gap < 0) {
    for (let x = a; x <= before; x++) if (rest.bottom[x] > t) return;
  }
  return { box, rest };
}

// Candidate boundaries too close to a neighbouring stroke can disappear
// from the geometric projection. Only admit a narrow valley when there
// is a separate character centre on both sides. Preserve the uncut edge.
function explore(spans, p, heat, threshold) {
  if (!heat || !threshold) return spans;
  const { at, step } = heat;
  const { cols, bridge, thick, side } = p;
  const peak = (x, sign) => {
    let top = 0;
    for (let t = 3; t <= 11; t++) top = Math.max(top, at(x + t * step * sign, 1));
    return top;
  };
  const result = [];
  for (const original of spans) {
    let { a, b, penalty } = original;
    if (b - a > side * 0.55) {
      const reach = Math.max(2, Math.ceil(side * 0.16));
      const picks = [];
      for (let x = a + reach; x + reach <= b; x++) {
        const v = at(x, 0);
        if (v < threshold || bridge[x] > 2.1 * thick || at(x, 1) > 0.29) continue;
        const merit =
          v - (0.19 * bridge[x]) / thick - (0.4 * Math.min(cols[x - 1], cols[x])) / side;
        if (merit < threshold * 0.54 || Math.min(peak(x, -1), peak(x, 1)) < 0.47) continue;
        picks.push({ x, merit });
      }
      const found = [];
      for (const { x } of picks.sort((p, q) => q.merit - p.merit))
        if (found.every((i) => Math.abs(i - x) > side * 0.39)) found.push(x);
      for (const x of found.sort((a, b) => a - b)) {
        result.push({ a, b: x, penalty });
        a = x;
        penalty = 0.35 + (0.42 * bridge[x]) / thick;
      }
    }
    result.push({ a, b, penalty });
  }
  return result;
}

export function handPartitions(line, spacings, collect, review=false) {
  let p = project(line);
  if (!p) return spacings.map(() => []);
  const last = endMark(line, p);
  if (last) p = last.rest;
  const heat = collect ? positionMap(line, p, review) : null;
  const spans = explore(fragments(p), p, heat, 0.52);
  const nominal = expectedWidth(line, p, spans);
  if (collect) {
    collect.side = p.side;
    collect.heat = heat;
    collect.spans = spans;
  }
  return spacings.map((spacing) => {
    const full = spacing === 1 ? collect : undefined;
    const path = partition(line, p, spans, nominal, spacing, full);
    if (last) {
      const stop = { from: spans.length, to: spans.length + 1, box: last.box, cost: 0 };
      path.push(stop);
      if (full) full.push({ ...stop, mark: last.box.mark, side: p.side });
    }
    return path;
  });
}

export function handCells(line, spacing = 1) {
  return handPartitions(line, [spacing])[0]
    .map(({ box }) => box)
    .filter(Boolean);
}

// Preserve the best paths for three writing scales. An additional edge is
// evaluated only if some complete path through it has low geometric cost.
// The two passes avoid recognizing all possible groups of stroke fragments.
export function handLattice(line, review=false) {
  const edges = [];
  const primary = handPartitions(line, [1, 0.82, 1.25], edges, review);
  if (!edges.length) return [];
  const forward = [0],
    backward = [];
  for (const e of edges)
    forward[e.to] = Math.min(forward[e.from] + e.cost, forward[e.to] ?? Infinity);
  backward[forward.length - 1] = 0;
  for (let i = edges.length - 1; i >= 0; i--) {
    const e = edges[i];
    backward[e.from] = Math.min(backward[e.to] + e.cost, backward[e.from] ?? Infinity);
  }
  const key = (e) => e.from + ',' + e.to;
  const required = new Map(primary.flat().map((e) => [key(e), e]));
  const result = [];
  for (const e of edges) {
    e.extra = !required.delete(key(e));
    const delta = forward[e.from] + e.cost + backward[e.to] - backward[0];
    if (!e.extra || delta < 0.92) result.push(e);
    else if (
      line.vertical &&
      delta < 2.1 &&
      e.box &&
      Math.min(e.box.width, e.box.height) > 0.7 * e.side
    ) {
      // A wide gap between stacked radicals can outweigh even a strong
      // visual match. Keep near-square alternatives in vertical columns,
      // with a surcharge for departing from the best geometric path.
      e.cost += (delta - 0.92) * 0.4;
      result.push(e);
    }
  }
  // A wider scale may propose edges absent at nominal width.
  for (const e of required.values()) result.push({ ...e, side: edges.side });
  if (edges.heat) {
    const { at, step } = edges.heat;
    const spans = edges.spans;
    for (const e of result) {
      if (!e.box || e.to > spans.length) continue;
      const a = spans[e.from].a,
        b = spans[e.to - 1].b;
      const x = e.from ? (spans[e.from - 1].b + a) / 2 : 0;
      const mid = (a + b) / 2;
      e.bound = e.from ? Math.max(at(x, 0), at(x - step * 0.52, 0), at(x + step * 0.52, 0)) : 1;
      e.center = Math.max(at(mid, 1), at(mid - step, 1), at(mid + step, 1));
      e.latin = at(mid, 6);
      e.stop = at(mid, 7);
    }
  }
  // Width filtering can strand fragments. Skip crops that cannot lie
  // on any complete path, before invoking the visual recognizer.
  result.sort((a, b) => a.to - b.to);
  const starts = [true],
    ends = [];
  for (const e of result) if (starts[e.from]) starts[e.to] = true;
  ends[forward.length - 1] = true;
  for (let i = result.length - 1; i >= 0; i--) {
    const e = result[i];
    if (ends[e.to]) ends[e.from] = true;
  }
  return result.filter((e) => starts[e.from] && ends[e.to]);
}
