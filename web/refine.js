import { normalize, roughScores } from './image.js?v=2';

const threshold = 160;

// Split 64x64 foreground into eight-connected components. Ignore isolated
// specks and skip very busy crops, where strokes often resemble accents.
function components(big) {
  const mask = Uint8Array.from(big, (v) => +(v >= threshold)),
    parts = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const pixels = [i];
    let x = 64,
      y = 64,
      r = 0,
      b = 0;
    mask[i] = 0;
    for (const j of pixels) {
      const col = j % 64,
        row = j >> 6;
      x = Math.min(x, col);
      y = Math.min(y, row);
      r = Math.max(r, col);
      b = Math.max(b, row);
      for (let u = Math.max(0, col - 1); u <= Math.min(63, col + 1); u++)
        for (let v = Math.max(0, row - 1); v <= Math.min(63, row + 1); v++) {
          const k = u + 64 * v;
          if (mask[k]) {
            mask[k] = 0;
            pixels.push(k);
          }
        }
    }
    if (pixels.length >= 4) parts.push({ x, y, r, b, pixels, w: r - x + 1, h: b - y + 1 });
    if (parts.length > 10) return [];
  }
  return parts;
}

// Flood exterior background with four neighbours (complementary to ink).
// Also count rows that cross two strokes, for touching dakuten.
function interior(big, box) {
  const queue = [],
    white = new Set();
  let gaps = 0;
  for (let y = box.y; y <= box.b; y++) {
    let runs = 0;
    for (let x = box.x; x <= box.r; x++) {
      const i = 64 * y + x;
      if (big[i] >= threshold) {
        if (x === box.x || big[i - 1] < threshold) runs++;
      } else if (x === box.x || x === box.r || y === box.y || y === box.b) queue.push(i);
      else white.add(i);
    }
    if (runs === 2) gaps++;
  }
  for (const i of queue)
    for (const j of [i - 1, i + 1, i - 64, i + 64]) if (white.delete(j)) queue.push(j);
  return { area: white.size, gaps };
}

function accent(big, parts) {
  const dots = parts
    .filter(
      (d) => d.x >= 30 && d.y <= 20 && d.b <= 29 && d.w <= 16 && d.h <= 21 && d.h >= 3 && d.w >= 2,
    )
    .sort((a, b) => a.x - b.x);
  if (!dots.length || dots.length > 2) return;
  const body = parts.filter((p) => !dots.includes(p));
  if (!body.some((d) => d.x < 22) || !body.some((d) => d.b >= 43)) return;
  const [a, b] = dots;
  let mark = '\u3099';
  if (b) {
    if (
      b.x - a.x < 4 ||
      b.x - a.x > 17 ||
      Math.abs(a.y - b.y) > 9 ||
      a.y + 5 < b.y ||
      Math.min(a.h, b.h) < 0.45 * Math.max(a.h, b.h)
    )
      return;
  } else {
    if (a.w < 6 || a.h < 6 || a.r < 43) return;
    const { area, gaps } = interior(big, a);
    if (area && Math.min(a.w, a.h) >= 0.65 * Math.max(a.w, a.h)) mark = '\u309a';
    else if (gaps < a.h * 0.23) return;
  }
  const ink = new Uint8Array(4096);
  for (const c of body) for (const i of c.pixels) ink[i] = 255;
  const crop = normalize(ink, 64, 64);
  if (crop) return { crop, mark };
}

// Reward visible extra strokes only. Missing dots or an open loop can
// also be a result of thresholding and do not count against a reading.
function supportsRunnerUp(big, parts, top, second, gap) {
  if (
    gap <= 0.75 &&
    'いうくけこしつてとにひへりれろわんアイウエオカキクケコサシスセソタチツテトナニノハヒフヘホミメモヤユヨラリレワヲン'.includes(
      top,
    ) &&
    'あおすなぬねのはほまみむめゆよる'.includes(second)
  )
    return parts.some((p) => p.w >= 12 && p.h >= 12 && interior(big, p).area >= 16);
  if (gap > 2 || !'ノレソン'.includes(top) || !'ソンシツ'.includes(second)) return false;
  const strokes = (c) => ('ノレ'.includes(c) ? 1 : 'ソン'.includes(c) ? 2 : 3);
  if (strokes(top) >= strokes(second) || parts.length !== strokes(second)) return false;
  const [main, ...dots] = [...parts].sort((a, b) => b.pixels.length - a.pixels.length);
  return (
    main.h >= 24 &&
    dots.every(
      (d) =>
        d.pixels.length >= 8 && d.pixels.length < main.pixels.length / 2 && d.b <= 36 && d.r <= 45,
    )
  );
}

// Tie-break among plausible kana readings from connected strokes in the normalized 64px crop.
function preferStrokeShape(parts, labels, scores, best) {
  const top = labels[best],
    max = scores[best];
  if (!'ツソアをフノホラ'.includes(top)) return;
  const [m, a, b] = [...parts].sort((v, w) => w.pixels.length - v.pixels.length);
  const promote = (c, margin = 3) => {
    const k = labels.indexOf(c);
    if (k >= 0 && max - scores[k] <= margin) scores[k] = max + 0.25;
  };
  if (!m) return;
  if ('フノホ'.includes(top)) {
    // Count distinct ink runs along both axes in the main stroke.
    const mask = new Uint8Array(4096),
      rows = new Uint8Array(64),
      cols = new Uint8Array(64);
    for (const i of m.pixels) mask[i] = 1;
    for (const i of m.pixels) {
      if (!(i % 64) || !mask[i - 1]) rows[i >> 6]++;
      if (i < 64 || !mask[i - 64]) cols[i % 64]++;
    }
    const split = (a, lo, hi) => a.slice(lo, hi).filter((v) => v >= 2).length;
    // A second downward stroke under the top bar, or a cross stroke.
    if (top === 'フ' && !a && split(rows, m.y + m.h / 4, m.b) >= 8) return promote('ア', 2);
    if (top === 'ノ' && !a && split(cols, m.x, m.r) >= 8 && split(rows, m.y, m.b) >= 2)
      return promote('メ');
    // A single left sweep, no right-hand stroke.
    if (
      top === 'ホ' &&
      !b &&
      split(rows, m.y, m.b) >= 12 &&
      !m.pixels.some((i) => i % 64 > 40 && i >> 6 > 36)
    )
      return promote('オ');
  }
  // Rounded outer edges of the second stroke distinguish う from a flat ラ.
  if (
    top === 'ラ' &&
    parts.length === 2 &&
    a.b < m.y &&
    !m.pixels.some(
      (i) => (i >> 6 <= m.y + 3 && i % 64 < m.x + 4) || (i >> 6 === m.y && i % 64 > m.r - 4),
    )
  )
    return promote('う', 2);

  if (top === 'ア' && parts.length === 2 && a.w > 4 * a.h && a.b < 20 && m.x > a.x && m.h >= m.w)
    return promote('フ');
  if (top === 'ツ' && parts.length === 3 && m.w > m.h && a.b <= 42 && b.b <= 42) {
    const dx = Math.abs(a.x + a.r - b.x - b.r),
      dy = Math.abs(a.y + a.b - b.y - b.b);
    // The dots are stacked, or one reaches well down the left edge.
    if (dy > dx || Math.max(a.b, b.b) >= (m.b + m.y) / 2) return promote('シ');
  }
  if (
    top === 'ソ' &&
    parts.length === 2 &&
    a.w >= a.h &&
    a.b <= 32 &&
    ((m.y >= a.y && a.r < m.x) || (m.x <= a.x && m.w >= 0.9 * m.h && a.x < 24))
  )
    return promote('ン');
  if (top === 'を' && parts.length <= 2) {
    // Look for two separate upper crossbars, allowing a common tilt.
    for (const slope of [0, 0.25, 0.5, 0.75, 1]) {
      const h = new Uint16Array(32);
      for (const j of m.pixels) {
        const y = Math.round((j >> 6) + slope * ((j % 64) - 32));
        if (y >= 0 && y < 32) h[y]++;
      }
      let first = -1;
      for (let y = 5; y < 31; y++)
        if (h[y - 1] + h[y] + h[y + 1] >= 1.5 * m.w) {
          if (first < 0) first = y;
          if (y - first >= 8) return promote('き');
        }
    }
  }
}

// Called only by the image-only SDK. Keep the rough-mode path intact.
export function refine(vision, labels, { big, small }, rough = false) {
  const scores = vision(big, small);
  if (rough) return roughScores(vision, big, scores);
  const parts = components(big);
  if (!parts.length) return scores;
  let best = 0,
    next = 1;
  if (scores[1] > scores[0]) [best, next] = [1, 0];
  for (let i = 2; i < scores.length; i++) {
    if (scores[i] > scores[best]) {
      next = best;
      best = i;
    } else if (scores[i] > scores[next]) next = i;
  }
  const top = labels[best],
    max = scores[best];
  const hit = accent(big, parts);
  if (hit) {
    const clean = vision(hit.crop.big, hit.crop.small);
    const base = labels[clean.indexOf(Math.max(...clean))];
    const voiced = (base + hit.mark).normalize('NFC');
    const id = voiced.length === 1 ? labels.indexOf(voiced) : -1;
    // Keep an existing accent on the same base. The new reading must
    // also be supported by the score of the unmodified image.
    if (
      id >= 0 &&
      max - scores[id] <= 3 &&
      top !== voiced &&
      !(top !== base && top.normalize('NFD')[0] === base)
    ) {
      scores[id] = max + 0.5;
      return scores;
    }
  }
  if (supportsRunnerUp(big, parts, top, labels[next], max - scores[next]))
    scores[next] = max + 0.25;
  else preferStrokeShape(parts, labels, scores, best);
  return scores;
}

// A form may specify the writing system in advance. Apply the constraint
// before selecting the top five, even when the first global hit is a kanji.
export function restrictScript(scores, labels, script = 'all') {
  if (script === 'all') return scores;
  const allowed =
    script === 'kana' ? /[ぁ-ゖァ-ヺー]/ : script === 'hiragana' ? /[ぁ-ゖー]/ : /[ァ-ヺー]/;
  return scores.map((z, i) => (allowed.test(labels[i]) ? z : -Infinity));
}
