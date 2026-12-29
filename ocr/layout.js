import { normalize } from '../web/image.js';
import { fixedPitch, rejoinPrint } from './typeset.js';
import { voicedBase, splitRing } from './dakuten.js?v=2';
import { preparePage, trimTrails } from './paper.js?v=2';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function quantile(list, q) {
  if (!list.length) return 0;
  list.sort((a, b) => a - b);
  return list[Math.floor((list.length - 1) * q)];
}

// A low stroke or a high accent may occupy the same scan lines as the
// next line. A tall run can still contain a deep, sustained local valley.
function separateRows(rows, { t, b }, scale) {
  const radius = Math.round(scale);
  if (radius < 4 || b - t < 1.6 * scale) return [{ t, b }];
  const margin = Math.round(0.54 * scale);
  const limit = new Float64Array(b - t);
  function peaks(start, step) {
    const queue = [];
    let head = 0;
    for (let i = start; i >= t && i < b; i += step) {
      while (head < queue.length && Math.abs(i - queue[head]) > radius) head++;
      while (queue.length > head && rows[queue.at(-1)] <= rows[i]) queue.pop();
      queue.push(i);
      const peak = rows[queue[head]];
      limit[i - t] = step === 1 ? peak : Math.min(limit[i - t], peak);
    }
  }
  peaks(t, 1);
  peaks(b - 1, -1);
  const weak = (y) => rows[y] <= 0.1 * limit[y - t];
  const out = [];
  let start = t;
  for (let y = t + margin; y < b - margin; y++) {
    if (!weak(y)) continue;
    const a = y;
    while (y < b && weak(y)) y++;
    if (y - a < Math.max(2, scale * 0.035)) continue;
    const middle = (a + y) >> 1;
    let cut = middle;
    for (let k = a; k < y; k++)
      if (
        rows[k] < rows[cut] ||
        (rows[k] === rows[cut] && Math.abs(k - middle) < Math.abs(cut - middle))
      )
        cut = k;
    if (cut - start < margin || b - cut < margin) continue;
    let end = cut;
    while (end > start && !rows[end - 1]) end--;
    out.push({ t: start, b: end });
    start = cut;
    while (start < b && !rows[start]) start++;
  }
  out.push({ t: start, b });
  return out;
}

function bands({ ink, w, h, scale }) {
  const rows = new Uint32Array(h);
  for (let i = 0; i < ink.length; i++) if (ink[i]) rows[Math.floor(i / w)]++;
  const runs = [];
  // A single stray pixel must not bridge two otherwise independent lines.
  const floor = clamp(Math.round(scale * 0.02), 1, 5);
  let last;
  for (let y = 0; y < h; y++) {
    if (rows[y] < floor) continue;
    if (!last || y - last.b > Math.max(2, scale * 0.17)) {
      last = { t: y, b: y + 1, count: 0 };
      runs.push(last);
    }
    last.b = y + 1;
    last.count += rows[y];
  }
  // Rejoin a detached mark above or below the main body of a line.
  const lines = [];
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i],
      prev = lines.at(-1),
      next = runs[i + 1];
    if (r.b - r.t < scale * 0.34) {
      const up = prev ? r.t - prev.b : Infinity,
        down = next ? next.t - r.b : Infinity;
      if (Math.min(up, down) < scale * 0.38) {
        if (up <= down) {
          prev.b = r.b;
          prev.count += r.count;
        } else {
          next.t = r.t;
          next.count += r.count;
        }
        continue;
      }
    }
    if (r.count >= Math.max(10, scale * 0.7)) lines.push(r);
  }
  const bands = lines.flatMap((line) => separateRows(rows, line, scale));
  // Route a boundary around ascenders and descenders. Only move the
  // boundary where a horizontal strip actually intersects ink.
  for (let i = 1; i < bands.length; i++) {
    const prev = bands[i - 1],
      next = bands[i],
      cut = next.t;
    if (prev.b !== cut || !rows[cut]) continue;
    const reach = Math.round(scale * 0.2);
    const edge = (prev.lower = next.upper = new Int32Array(w).fill(cut));
    const occupied = (x, y) => {
      const end = Math.min(w - 1, x + reach);
      for (let col = Math.max(0, x - reach); col <= end; col++) if (ink[y * w + col]) return true;
      return false;
    };
    for (let x = 0; x < w; x++) {
      for (let d = 0; d <= reach; d++) {
        if (!occupied(x, cut + d)) {
          edge[x] = cut + d;
          break;
        }
        if (!occupied(x, cut - d)) {
          edge[x] = cut - d;
          break;
        }
      }
      prev.b = Math.max(prev.b, edge[x]);
      next.t = Math.min(next.t, edge[x]);
    }
  }
  return bands;
}

function projections({ w, ink }, { t, b, upper, lower }) {
  const cols = new Uint32Array(w),
    top = new Int32Array(w).fill(b),
    bottom = new Int32Array(w);
  for (let y = t; y < b; y++)
    for (let x = 0; x < w; x++) {
      if (!ink[y * w + x] || (upper && y < upper[x]) || (lower && y >= lower[x])) continue;
      cols[x]++;
      top[x] = Math.min(top[x], y);
      bottom[x] = y + 1;
    }
  return { cols, top, bottom };
}

// Propose boundaries in white space (including gaps between radicals),
// plus local minima where two neighbouring characters may be touching.
function pieces(cols, H) {
  const spans = [];
  const valley = Math.max(1, Math.round(H * 0.09));
  for (let x = 0; x < cols.length;) {
    if (!cols[x]) {
      x++;
      continue;
    }
    const left = x;
    while (cols[x]) x++;
    const right = x;
    let a = left;
    if (right - left > 1.24 * H) {
      const radius = Math.max(2, Math.floor(H * 0.14));
      for (let mid = left + radius; mid < right - radius; mid++) {
        if (cols[mid] > valley) continue;
        let cut = true;
        for (let j = 1; j <= radius; j++)
          if (cols[mid - j] < cols[mid] || cols[mid + j] <= cols[mid]) {
            cut = false;
            break;
          }
        if (cut) {
          spans.push({ a, b: mid });
          a = mid;
        }
      }
    }
    spans.push({ a, b: right });
  }
  return spans;
}

function punctuation(ink, w, rect, H, row) {
  const { x, y, width, height } = rect;
  if (width > H * 0.38 || height > H * 0.4 || y + height < row.b - 0.24 * H) return null;
  let hollow = 0;
  for (let j = y; j < y + height; j++) {
    let runs = 0,
      on = false;
    for (let i = x; i < x + width; i++) {
      const dot = !!ink[j * w + i];
      if (dot && !on) runs++;
      on = dot;
    }
    if (runs > 1) hollow++;
  }
  return hollow > height * 0.2 ? '。' : '、';
}

// A full stop can start under the end of a stroke, e.g. す。 There
// need not be a clear column separating it from the preceding character.
// Lift detached, hollow rings out of the projection, preserving their boxes.
function liftStops({ ink, w }, row, H) {
  const stops = [];
  const start = Math.floor(row.b - 0.48 * H);
  for (let y = Math.max(row.t + 1, start); y < row.b; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (ink[i] !== 255) continue;
      const queue = [i];
      ink[i] = 127;
      let l = x,
        r = x,
        b = y;
      for (let k = 0; k < queue.length; k++) {
        const pos = queue[k],
          px = pos % w,
          py = Math.floor(pos / w);
        l = Math.min(l, px);
        r = Math.max(r, px);
        b = Math.max(b, py);
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (py + dy < start || py + dy >= row.b || px + dx < 0 || px + dx >= w) continue;
            const p = pos + dx + dy * w;
            if (ink[p] === 255) {
              ink[p] = 127;
              queue.push(p);
            }
          }
      }
      const width = r - l + 1,
        height = b - y + 1;
      if (
        y <= start ||
        width < 4 ||
        height < 4 ||
        width > H * 0.46 ||
        height > H * 0.46 ||
        width / height < 0.68 ||
        width / height > 1.5 ||
        b < row.b - H * 0.18
      )
        continue;
      const mid = (l + r) >> 1;
      let clear = true;
      // A loop with ink above it may be a lower radical (品, 器).
      const edge = Math.ceil(width * 0.22);
      for (let t = row.t; t < y && clear; t++)
        for (let a = l + edge; a <= r - edge; a++)
          if (ink[t * w + a]) {
            clear = false;
            break;
          }
      if (!clear || ink[((b + y) >> 1) * w + mid]) continue;
      const rect = { x: l, y, width, height };
      if (punctuation(ink, w, rect, H * 1.25, row) !== '。') continue;
      for (const p of queue) ink[p] = 0;
      stops.push({ ...rect, mark: '。' });
    }
  for (let i = Math.max(row.t, start) * w; i < row.b * w; i++) if (ink[i] === 127) ink[i] = 255;
  return stops;
}

function characters(page, row, spacing) {
  const { w, ink, scale } = page;

  const rawHeight = row.b - row.t;
  const body = clamp(rawHeight, scale * 0.76, Math.max(scale * 1.32, 12));
  const stops = liftStops(page, row, body);
  const { cols, top, bottom } = projections(page, row);
  const spans = pieces(cols, rawHeight > 1.45 * scale ? scale : body);
  const widths = spans.map(({ a, b }) => b - a).filter((x) => x > body * 0.53 && x < 1.28 * body);
  // For short samples without a stable pitch and lines with strong size
  // variation use the local glyph height to distinguish letters from radicals.
  const adaptive = widths.length < 3 || rawHeight > 1.45 * scale;
  // With only a few width observations detached radicals can pull
  // the estimate down. For longer lines allow the measured narrow pitch.
  const minWidth = widths.length < 6 ? 0.9 * body : 0;
  const H =
    (widths.length >= 3 ? Math.max(minWidth, 0.36 * body + 0.64 * quantile(widths, 0.65)) : body) *
    spacing;
  // Find the lowest-cost partition of ink runs instead of treating every
  // blank column as a break (which splits 川, い, and most complex kanji).
  const costs = [0],
    parents = [];
  for (let i = 0; i < spans.length; i++) {
    const end = spans[i].b;
    let score = Infinity,
      box,
      hi = 0,
      lo = row.b,
      area = 0,
      inside = 0;
    for (let j = i; j >= 0; j--) {
      const x = spans[j].a,
        W = end - x;
      if (j < i && W > 1.65 * H) break;
      const gap = j ? x - spans[j - 1].b : H;
      for (let p = x; p < spans[j].b; p++) {
        area += cols[p];
        lo = Math.min(lo, top[p]);
        hi = Math.max(hi, bottom[p]);
      }
      const rect = { x, y: lo, width: W, height: hi - lo };
      const mark = punctuation(ink, w, rect, H, row);
      const local = adaptive ? clamp(rect.height * 1.1, 0.53 * H, H) : H;
      const narrow = Math.max(0, 0.82 - W / local);
      const joined = adaptive && !inside && j < i;
      const wide = Math.max(0, W / H - 1.02, W / local - (joined ? 1 : 1.18));
      const separation =
        j === 0 ? 0 : gap === 0 ? (adaptive ? 0.38 : 1.2) : 0.85 * Math.exp((-11 * gap) / H);
      const shape = mark ? -0.22 : 2.2 * narrow * narrow + 7 * wide * wide + 0.1;
      const whitespace =
        !adaptive || W < H * 0.82
          ? 0
          : Math.max(0, inside / clamp(rect.height, 0.7 * H, H) - 0.135) * 8;
      const candidate = costs[j] + shape + separation + whitespace;
      inside = Math.max(inside, gap);
      if (candidate < score) {
        score = candidate;
        box = { rect, mark, area, prev: j };
      }
    }
    parents.push(box);
    costs.push(score);
  }
  const result = [];
  for (let i = parents.length; i > 0;) {
    const { rect, mark, area, prev } = parents[i - 1];
    if (area >= Math.max(3, H * 0.12) && (mark || Math.max(rect.width, rect.height) >= H * 0.23))
      result.push({ ...rect, mark });
    i = prev;
  }
  if (page.rough) {
    // A uniform-width pen may not taper in the gap. When the partition
    // has already separated two letters, omit the single line crossing it.
    const thin = (x) => cols[x] && bottom[x] - top[x] <= H * 0.11;
    for (let i = 1; i < result.length; i++) {
      const left = result[i],
        right = result[i - 1];
      if (left.mark || right.mark || left.x + left.width !== right.x) continue;
      let a = right.x,
        b = a;
      while (a > left.x && thin(a - 1)) a--;
      while (b < right.x + right.width && thin(b)) b++;
      if (
        b - a < H * 0.12 ||
        b - a > H * 0.78 ||
        Math.min(a - left.x, right.x + right.width - b) < H * 0.38
      )
        continue;
      left.width = a - left.x;
      right.width -= b - right.x;
      right.x = b;
    }
  }
  return result.concat(stops).sort((a, b) => a.x - b.x);
}

// Recover a detached left stroke only if joining the neighbouring
// rectangles produces two tall legs with a separate pair of dakuten or a ring.
function joinVoiced(page, boxes) {
  const result = [];
  for (const next of boxes) {
    const prev = result.at(-1);
    if (
      prev &&
      !prev.mark &&
      !next.mark &&
      prev.width < prev.height * 0.48 &&
      prev.height > next.height * 0.55
    ) {
      const y = Math.min(prev.y, next.y);
      const width = next.x + next.width - prev.x;
      const height = Math.max(prev.y + prev.height, next.y + next.height) - y;
      const rect = { x: prev.x, y, width, height, mark: null };
      if (
        width <= height * 1.5 &&
        width >= height * 0.65 &&
        next.x - prev.x - prev.width < height * 0.54
      ) {
        const pixels = crop(page, rect);
        if (pixels && (voicedBase(pixels.big)?.legs || splitRing(pixels.big))) {
          result[result.length - 1] = rect;
          continue;
        }
      }
    }
    result.push(next);
  }
  return result;
}

export function segment(rgba, w, h, options = {}) {
  const page = preparePage(rgba, w, h, options);
  if (options.rough) {
    page.rough = true;
    trimTrails(page, bands(page));
  }
  const lines = bands(page)
    .map((row) => joinVoiced(page, characters(page, row, clamp(options.spacing ?? 1, 0.65, 1.4))))
    .filter((row) => row.length);
  const pitch = !page.rough && (options.spacing ?? 1) === 1 ? fixedPitch(lines) : 0;
  if (pitch) for (let i = 0; i < lines.length; i++) lines[i] = rejoinPrint(lines[i], pitch);
  const count = lines.reduce((n, line) => n + line.length, 0);
  if (count > 2500)
    throw new Error('検出数が2,500字を超えました。余白を除くか、画像を分けてください。');
  return { ...page, lines, count, pitch };
}

export function crop(page, rect) {
  const { x, y, width, height } = rect;
  const stride = width + 2;
  const mask = new Uint8Array(stride * (height + 2));
  for (let j = 0; j < height; j++) {
    const i = (y + j) * page.w + x;
    mask.set(page.ink.subarray(i, i + width), (j + 1) * stride + 1);
  }
  return normalize(mask, stride, height + 2);
}

export function originalBox({ offsets }, { x, y, width, height }) {
  const left = offsets[x],
    right = offsets[x + width - 1];
  return { x, y: y - Math.max(left, right), width, height: height + Math.abs(left - right) };
}

// Ruled cells are already deskewed. Bound the row by its frame so an
// adjacent cell can never contribute ink to a glyph or to its spacing.
export function cellLine(ink, stride, { x, y, width, height }, spacing = 1) {
  const w = width + 4,
    h = height + 4;
  const page = { w, h, scale: height, ink: new Uint8Array(w * h), offsets: new Int32Array(w) };
  for (let j = 0; j < height; j++) {
    const i = (j + y) * stride + x;
    page.ink.set(ink.subarray(i, i + width), (j + 2) * w + 2);
  }
  const boxes = characters(page, { t: 2, b: h - 2 }, spacing);
  page.lines = [boxes];
  page.count = boxes.length;
  return page;
}
