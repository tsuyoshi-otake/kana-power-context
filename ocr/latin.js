import { decode, linear } from '../web/models.js';
import { latinCodes } from './latin-data.js';

const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ¥';
let layers;
function network() {
  if (layers) return layers;
  const bytes = Uint8Array.from(atob(latinCodes), (c) => c.charCodeAt(0));
  let i = 0;
  const take = (n) => bytes.slice(i, (i += n));
  const layer = (rows, cols) =>
    decode(
      {
        q: take(5 * Math.ceil(rows / 10) * cols),
        g: [1.12, 0.715, 0.465, 0.3, 0.19],
        s: new Float32Array(take(4 * rows).buffer),
        b: new Float32Array(take(4 * rows).buffer),
      },
      '',
    );
  layers = [layer(90, 170), layer(alphabet.length, 90)];
  return layers;
}
// Area resampling to a 12 × 14 occupancy map and two aspect-ratio features.
function logits(ink, w, box) {
  const { x, y, width: W, height: H } = box;
  const vector = new Float32Array(170);
  for (let j = 0; j < H; j++) {
    const t = (j * 14) / H,
      b = ((j + 1) * 14) / H;
    for (let i = 0; i < W; i++) {
      if (!ink[(y + j) * w + x + i]) continue;
      const l = (i * 12) / W,
        r = ((i + 1) * 12) / W;
      for (let v = Math.floor(t); v < b; v++) {
        const dy = Math.min(v + 1, b) - Math.max(v, t);
        for (let u = Math.floor(l); u < r; u++) {
          vector[v * 12 + u] += dy * (Math.min(u + 1, r) - Math.max(u, l));
        }
      }
    }
  }
  for (let i = 0; i < 168; i++) vector[i] -= 0.25;
  vector[168] = 3 * (Math.min(W / H, 1.5) - 0.65);
  vector[169] = Math.max(0, 1.8 - (5 * W) / H);
  const [a, b] = network();
  return linear(
    linear(vector, a, (z) => Math.max(0, z)),
    b,
  );
}

// Profile a small glyph for ambiguities between single strokes, bars and forks.
function topology(ink, w, { x, y, width: W, height: H }, z) {
  let top = 0,
    bottom = 0,
    middle = 0,
    forks = 0,
    legs = 0,
    wide = 0,
    clutter = 0;
  for (let j = 0; j < H; j++) {
    const at = (y + j) * w + x;
    let n = 0,
      runs = 0;
    for (let i = 0; i < W; i++)
      if (ink[at + i]) {
        n++;
        if (!i || !ink[at + i - 1]) runs++;
      }
    if (runs >= 4) clutter++;
    if (j < H * 0.26) {
      top = Math.max(top, n);
      if (runs === 2) forks++;
    } else if (j > H * 0.7) {
      bottom = Math.max(bottom, n);
      if (runs === 2) legs++;
    } else middle = Math.max(middle, n);
    wide = Math.max(wide, n);
  }
  if (W < H * 0.23 || (W < H * 0.42 && wide <= Math.max(2, H * 0.12))) {
    z[1] = Math.max(...z) + 3;
  }
  if (W >= 0.36 * H && middle >= 0.93 * W && top < 0.54 * W && bottom < 0.39 * W) {
    z[4] = Math.max(z[4], Math.max(...z) + 3);
  }
  // A 7 can have a long flag; a 9 usually has a closed upper loop.
  if (z[9] >= Math.max(...z) - 1 && z[7] >= z[9] - 7 && !hasLoop(ink, w, x, y, W, H)) z[7] += 6;
  if (middle < W * 0.8 && W > 0.4 * H && z[0] >= Math.max(...z) - 6 && hasLoop(ink, w, x, y, W, H))
    z[0] += 5;
  if (top >= W * 0.65 && bottom >= W * 0.65 && middle <= W * 0.5 && W < H * 0.62) z[18] += 6;
  if (forks >= H * 0.15 && top < W * 0.6) {
    if (legs >= H * 0.14 && middle < W * 0.55) z[33] += 7;
    else if (bottom < W * 0.37 && middle < W * 0.5) z[34] += 5;
  }
  return clutter;
}
function hasLoop(ink, w, x, y, W, H) {
  const stride = W + 2;
  const mark = new Uint8Array(stride * (H + 2));
  let blank = mark.length;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++)
      if (ink[(y + j) * w + x + i]) {
        mark[(j + 1) * stride + i + 1] = 1;
        blank--;
      }
  const queue = [0];
  mark[0] = 1;
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    for (const q of [p - 1, p + 1, p - stride, p + stride])
      if (mark[q] === 0) {
        mark[q] = 1;
        queue.push(q);
      }
  }
  return blank - queue.length > 0.025 * W * H;
}
function regions(ink, w, h, box, split = true) {
  const left = Math.max(0, Math.round(box.x)),
    right = Math.min(w, Math.round(box.x + box.width));
  const top = Math.max(0, Math.round(box.y)),
    bottom = Math.min(h, Math.round(box.y + box.height));
  const spans = [];
  const cols = [];
  for (let x = left; x < right; x++) {
    let t = bottom,
      b = top,
      n = 0;
    for (let y = top; y < bottom; y++)
      if (ink[y * w + x]) {
        t = Math.min(t, y);
        b = y + 1;
        n++;
      }
    cols.push({ t, b, n });
  }
  function add(a, b) {
    let lo = bottom,
      hi = top,
      count = 0;
    for (let i = a; i < b; i++) {
      lo = Math.min(lo, cols[i].t);
      hi = Math.max(hi, cols[i].b);
      count += cols[i].n;
    }
    if (count < 2) return;
    const width = b - a,
      height = hi - lo;
    if (split && width > height * 1.1 && height >= 6) {
      let score = Infinity,
        cut;
      for (let i = a + Math.floor(height * 0.34); i <= b - Math.floor(height * 0.34); i++) {
        const cost = Math.min(cols[i].n, cols[i - 1].n) + 0.42 * Math.abs((a + b) / 2 - i);
        if (cost < score) {
          score = cost;
          cut = i;
        }
      }
      if (cut && score < height * 0.38) {
        add(a, cut);
        add(cut, b);
        return;
      }
    }
    spans.push({ x: left + a, y: lo, width, height });
  }
  for (let i = 0; i < cols.length;) {
    if (!cols[i].n) {
      i++;
      continue;
    }
    const l = i;
    while (i < cols.length && cols[i].n) i++;
    add(l, i);
  }
  return spans;
}
// A low comma can sit under the right edge of an overhanging stroke.
function detached(ink, w, box, H) {
  const { x, y, width: W, height: R } = box;
  if (W < 0.7 * H || R < 1.1 * H) return null;
  const seen = new Uint8Array(W * R);
  for (let j = R - 1; j >= 0.6 * R; j--)
    for (let i = W - 1; i >= 0.65 * W; i--) {
      if (seen[j * W + i] || !ink[(y + j) * w + x + i]) continue;
      let l = i,
        t = j,
        r = i,
        b = j;
      const queue = [j * W + i];
      seen[j * W + i] = 1;
      for (let k = 0; k < queue.length; k++) {
        const p = queue[k],
          px = p % W,
          py = Math.floor(p / W);
        for (let cy = Math.max(0, py - 1); cy <= Math.min(R - 1, py + 1); cy++)
          for (let cx = Math.max(0, px - 1); cx <= Math.min(W - 1, px + 1); cx++) {
            const pos = cy * W + cx;
            if (seen[pos] || !ink[(y + cy) * w + x + cx]) continue;
            l = Math.min(l, cx);
            t = Math.min(t, cy);
            b = Math.max(b, cy);
            r = Math.max(r, cx);
            seen[pos] = 1;
            queue.push(pos);
          }
      }
      if (
        queue.length < 2 ||
        l < 0.63 * W ||
        t < 0.62 * R ||
        b - t >= H * 0.55 ||
        r - l >= H * 0.35
      )
        continue;
      const copy = new Uint8Array(W * R);
      for (let py = 0; py < R; py++)
        copy.set(ink.subarray((y + py) * w + x, (y + py) * w + x + W), py * W);
      for (const p of queue) copy[p] = 0;
      const [main] = regions(copy, W, R, { x: 0, y: 0, width: W, height: R });
      if (main && main.width > W * 0.55) return { ink: copy, w: W, box: main };
    }
  return null;
}

// Confidence is a review hint, not a probability. A cell forced to digits
// should score poorly if its shapes were mostly nonnumeric.
function recognize(ink, w, box, mode, first) {
  const z = logits(ink, w, box);
  const clutter = topology(ink, w, box, z);
  const types = [];
  const max = Math.max(...z);
  for (const [a, b] of [
    [0, 10],
    [10, 36],
    [36, 37],
  ]) {
    if ((a === 10 && mode === 'number') || (a === 36 && (mode === 'code' || !first))) continue;
    let best = a;
    for (let i = a + 1; i < b; i++) if (z[i] > z[best]) best = i;
    const c = alphabet[best];
    let score = z[best];
    if (c === 'O' && z[0] > z[best] - 6) score -= 5;
    let runner = -Infinity;
    for (let i = a; i < b; i++) if (i !== best) runner = Math.max(runner, z[i]);
    const margin = z[best] - runner;
    const fit = 1 / (1 + Math.exp((5 - z[best]) * 0.42));
    const relative = Math.exp(Math.min(0, z[best] - max + 1.5) * 0.19);
    const quality =
      fit *
      relative *
      (1 - 0.32 * Math.exp(-margin * 0.34)) *
      (1 - Math.min(0.88, (2 * clutter) / box.height));
    types.push({ c, score, quality });
  }
  return types;
}

function decodeField(paths) {
  let states = [{ total: 0, text: '', sum: 0, min: 1 }];
  for (const row of paths) {
    states = row.map(({ c, score, quality }) => {
      let best;
      for (const prev of states) {
        const from = prev.text.at(-1);
        // Adjacent characters in a serial number tend to share a script.
        const cost =
          !from || /[¥,.-]/.test(c + from) ? 0 : /[0-9]/.test(from) !== /[0-9]/.test(c) ? 4 : 0;
        const total = prev.total + score - cost;
        if (!best || total > best.total)
          best = {
            total,
            text: prev.text + c,
            sum: prev.sum + quality,
            min: Math.min(prev.min, quality),
          };
      }
      return best;
    });
  }
  const best = states.sort((a, b) => b.total - a.total)[0];
  let confidence = (0.75 * best.sum) / paths.length + 0.25 * best.min;
  if (
    /[.,].*[A-Z]|^[,.-]$|[.,]$|[.,]{2}/.test(best.text) ||
    (best.text.includes(',') && !/^-?¥?\d{1,3}(,\d{3})+(\.\d+)?$/.test(best.text))
  )
    confidence *= 0.35;
  return { text: best.text, confidence };
}
// One horizontally written cell in the rectified grid. Foreground is nonzero.
// 'number' permits yen and digits, 'code' permits capitals and digits,
// 'mixed' permits both. Keep punctuation and leading zeroes as text.
export function readLatin(ink, w, h, box, mode = 'number') {
  const boxes = regions(ink, w, h, box);
  if (!boxes.length) return { text: '', confidence: 0 };
  const H = boxes.map((c) => c.height).sort((a, b) => a - b)[Math.floor(boxes.length * 0.7)];
  if (H < 4) return { text: '', confidence: 0 };
  const paths = [];
  const mark = (c) => [{ c, score: 9, quality: 0.95 }];
  for (const b of boxes) {
    if (b.height < H * 0.4 && b.width > 2 * b.height) paths.push(mark('-'));
    else if (b.height < H * 0.62 && b.width < H * 0.35)
      paths.push(mark(b.width >= b.height * 0.86 ? '.' : ','));
    else {
      const pair = detached(ink, w, b, H);
      if (pair) {
        paths.push(recognize(pair.ink, pair.w, pair.box, mode, !paths.length), mark(','));
      } else paths.push(recognize(ink, w, b, mode, !paths.length));
    }
  }
  const result = decodeField(paths);
  // Currency and grouped amounts are strong evidence for digits (e.g. 0 over O).
  if (mode !== 'number' && (result.text.startsWith('¥') || result.text.includes(','))) {
    const numeric = decodeField(paths.map((row) => row.filter(({ c }) => !/[A-Z]/.test(c))));
    if (numeric.confidence >= result.confidence) return numeric;
  }
  return result;
}

function bounds(parts) {
  const x = parts[0].x,
    y = Math.min(...parts.map((b) => b.y));
  return {
    x,
    y,
    width: parts.at(-1).x + parts.at(-1).width - x,
    height: Math.max(...parts.map((b) => b.y + b.height)) - y,
  };
}

export function readNumberSuffix(ink, w, h, box) {
  const parts = regions(ink, w, h, box, false);
  const gaps = [];
  for (let i = 1; i < parts.length - 2; i++) {
    const previous = parts[i - 1];
    const gap = parts[i].x - previous.x - previous.width;
    // A printed colon has two isolated dots and can follow a full-height label.
    let colon = false;
    if (
      i >= 2 &&
      previous.width < previous.height * 0.5 &&
      previous.height < parts[i].height * 0.85
    ) {
      let runs = 0,
        dark = false;
      for (let y = previous.y; y < previous.y + previous.height; y++) {
        const start = y * w + previous.x;
        const on = ink.subarray(start, start + previous.width).some(Boolean);
        if (on && !dark) runs++;
        dark = on;
      }
      colon = runs === 2;
    }
    if (colon || gap >= 0.56 * Math.max(parts[i].height, previous.height))
      gaps.push({ i, gap, colon });
  }
  for (const { i, colon } of gaps.sort((a, b) => b.gap - a.gap)) {
    const suffix = bounds(parts.slice(i));
    if (!colon && bounds(parts.slice(0, i)).height > suffix.height * 0.92) continue;
    const result = readLatin(ink, w, h, suffix);
    if (
      result.confidence > 0.58 &&
      /^[0-9]+(-[0-9]+)*$/.test(result.text) &&
      result.text.replaceAll('-', '').length >= 3
    )
      return { ...result, prefixCount: i, box: suffix };
  }
  return { text: '', confidence: 0 };
}

// The enclosing verticals and center bar of 日 help distinguish dates from
// long digit strings and prevent dropping digits that resemble other markers.
function dayMarker(ink, w, { x, y, width, height }) {
  const cols = new Uint32Array(width);
  let middle = 0;
  for (let j = 0; j < height; j++) {
    let row = 0;
    for (let i = 0; i < width; i++) {
      if (!ink[(y + j) * w + x + i]) continue;
      cols[i]++;
      row++;
    }
    if (j >= height * 0.28 && j < height * 0.7) middle = Math.max(middle, row);
  }
  const edge = Math.ceil(width / 3);
  return (
    middle >= 0.7 * width &&
    Math.max(...cols.subarray(0, edge)) >= 0.68 * height &&
    Math.max(...cols.subarray(-edge)) >= 0.68 * height
  );
}

// A date must have three marker glyphs in addition to plausible digits.
// Use the last text line when the smaller era label sits above the year.
export function readDate(ink, w, h, box) {
  const x = Math.max(0, Math.round(box.x)),
    right = Math.min(w, Math.round(box.x + box.width));
  let top = Math.max(0, Math.round(box.y)),
    bottom = Math.min(h, Math.round(box.y + box.height));
  let used = 0;
  for (let y = bottom - 1; y >= top; y--) {
    let blank = true;
    for (let i = x; i < right; i++)
      if (ink[y * w + i]) {
        blank = false;
        break;
      }
    if (!blank) used++;
    if (blank && used >= 9) {
      top = y + 1;
      break;
    }
  }
  const parts = regions(ink, w, h, { x, y: top, width: right - x, height: bottom - top }, false);
  const invalid = { text: '', confidence: 0 };
  if (parts.length < 9 || parts.length > 32) return invalid;
  const number = (group) => decodeField(group.map((b) => recognize(ink, w, b, 'number', false)));
  for (const month of [2, 1])
    for (const day of [2, 1]) {
      const start = parts.length - (4 + month + day + 3);
      if (start < 0) continue;
      const list = parts.slice(start);
      const marks = [list[4], list[5 + month], list.at(-1)];
      if (marks.some((b) => b.width < b.height * 0.65 || b.width > 1.55 * b.height || b.height < 6))
        continue;
      if (Math.max(...marks.map((b) => b.height)) > Math.min(...marks.map((b) => b.height)) * 1.4)
        continue;
      if (!dayMarker(ink, w, marks[2])) continue;
      const values = [
        number(list.slice(0, 4)),
        number(list.slice(5, 5 + month)),
        number(list.slice(-day - 1, -1)),
      ];
      const [Y, M, D] = values.map((r) => +r.text);
      const confidence = values.reduce((s, v) => s + v.confidence, 0) / 3;
      if (
        confidence < 0.6 ||
        Y < 1800 ||
        Y > 2299 ||
        !M ||
        M > 12 ||
        !D ||
        D > new Date(Date.UTC(Y, M, 0)).getUTCDate()
      )
        continue;
      const text = values.map((r, i) => r.text + '年月日'[i]).join('');
      return { text, confidence, box: bounds(list), prefixCount: start };
    }
  return invalid;
}

// A freehand line can mix kanji with tightly spaced digits or acronyms.
// Return alternatives per component. The caller must decide whether the
// surrounding run actually supports a switch to the Latin alphabet.
export function latinAlternatives({ ink, w, h }, box) {
  return regions(ink, w, h, box, false).map((part) => ({
    ...part,
    alternatives: recognize(ink, w, part, 'code', false),
  }));
}
