// Match the same predicted centre at different image scales. Each scale
// contributes at most once to a peak, including for repeated digits.
const digit = (c) => /^[0-9]$/.test(c);
const latin = (c) => /^[A-Za-z0-9πσμλ%±+=×/:().-]$/.test(c);
const kanji = (c) => /^\p{Script=Han}$/u.test(c);
const hira = (c) => /^[ぁ-ゖ]$/u.test(c);
const kata = (c) => /^[ァ-ヺー]$/u.test(c);
const mark = (c) => /^[。、・.]$/u.test(c);
const top = (b) => b?.choices?.[0] ?? '';
const end = (b) => b.x + b.width;
const left = (p) => p.mid - p.width * 0.5,
  right = (p) => p.mid + p.width * 0.5;
const mean = (items, get) => items.reduce((s, p) => s + get(p), 0) / items.length;

export function peaks(frames) {
  const clusters = [];
  for (const [view, seq] of frames.entries()) {
    for (const p of seq) {
      const d = p.side;
      let best,
        dist = Infinity;
      for (const g of clusters) {
        const a = Math.abs(g.mid - p.mid);
        if (
          g.view !== view &&
          a < Math.min(0.235 * d, 0.29 * (g.width + p.width) + 0.025 * d) &&
          a < dist
        ) {
          best = g;
          dist = a;
        }
      }
      if (!best) {
        best = { list: [] };
        clusters.push(best);
      }
      best.view = view;
      best.list.push(p);
      best.mid = mean(best.list, (q) => q.mid);
      best.width = mean(best.list, (q) => q.width);
    }
  }
  const all = [];
  for (const g of clusters) {
    const { list, mid, width } = g;
    if (list.length < 2) continue;
    const scores = new Map();
    for (const p of list) {
      const weight = Math.min(1, 0.48 + 0.1 * p.margin);
      for (const { c, v } of p.ranks)
        scores.set(c, (scores.get(c) ?? 0) + weight * p.prob * Math.exp(v * 0.56));
    }
    const ranked = [...scores.keys()].sort((a, b) => scores.get(b) - scores.get(a));
    const c = ranked[0],
      strength = scores.get(c);
    const v = list.filter((q) => q.c === c).length;
    all.push({ c, mid, width, side: list[0].side, strength, v, ranked, scores });
  }
  return all.sort((p, q) => p.mid - q.mid);
}

function bounds({ ink, w, h }, a, b) {
  let x = w,
    y = h,
    u = 0,
    v = 0;
  for (let r = 0; r < h; r++)
    for (let i = Math.max(0, a); i < Math.min(w, b); i++)
      if (ink[w * r + i]) {
        x = Math.min(x, i);
        u = Math.max(u, i + 1);
        y = Math.min(y, r);
        v = Math.max(v, r + 1);
      }
  if (x >= u || y >= v) return null;
  return { x, y, width: u - x, height: v - y };
}
function fromPeak(box, p) {
  const choices = p.ranked.filter((c) => c !== '□').slice(0, 5);
  return { ...box, choices, plain: p.c, confidence: Math.min(0.95, 0.36 + 0.2 * p.strength) };
}
function promote(b, q, p) {
  const choices = [...new Set([q, ...b.choices, ...p.ranked.filter((c) => c !== '□')])].slice(0, 5);
  return { ...b, choices };
}
function score(b, p, ctx) {
  const c = top(b),
    q = p.c,
    d = p.side;
  if (q === '□' || c === q) return -10;
  const candidate = b.choices.includes(q);
  const prior = p.scores.get(c) || 0;
  const change = kanji(c) || hira(c) || kata(c);
  const { nearDigit, nearLatin, nearKana, nearHira } = ctx;
  let value = p.strength - 0.65 * prior;
  const displacement = Math.abs(p.mid - b.x - b.width / 2) / d;
  const strong = b.confidence > 0.83 && change;
  if (digit(q)) {
    value += nearDigit ? 1.18 : nearLatin ? 0.6 : -0.75;
    if (kata(c) && nearKana) value -= 1.45;
    if (kanji(c) && b.width > 0.79 * d) value -= 0.85;
    if (digit(c)) value -= 0.4;
    if (nearDigit && /^[のロ〇ＯOoりIlリユZろムタちらSるフBク]$/.test(c)) value += 0.55;
  } else if (latin(q)) {
    value += nearLatin ? 0.47 : -1.1;
    if (kata(c) && nearKana) value -= 1.65;
    if (change && q !== '=' && !nearLatin) value -= 0.6;
    if (digit(c) && nearDigit) value -= 1.3;
    if (c.toLowerCase() === q.toLowerCase()) value -= 0.42;
  } else if (kata(q)) {
    value += nearKana ? 0.69 : -1.2;
    if (kanji(c) && strong) value -= 1;
    if (latin(c) && nearLatin) value -= 0.97;
  } else if (hira(q)) {
    value += nearHira ? 0.37 : 0.04;
    if (kata(c) && nearKana) value -= 1.1;
    if (mark(c) && q === 'っ') value += 0.87;
    if (latin(c) && nearLatin) value -= 0.75;
  } else if (kanji(q)) {
    value += candidate ? -0.17 : -1.5;
  } else if (mark(q)) {
    if (Math.max(b.width, b.height) > 0.52 * d) return -10;
    if (q === '.' && nearDigit) value += 0.69;
    else if (mark(c)) value -= 0.85;
  } else return -10;
  if ((hira(c) || kata(c)) && q.normalize('NFD')[0] === c.normalize('NFD')[0]) {
    if (q.normalize('NFD').length === 2) value += 1.17;
    else value -= 1;
  }
  if (candidate) value += 0.67;
  if (hira(c)) {
    if (hira(q) && c.normalize('NFD')[0] !== q.normalize('NFD')[0]) value -= 1.75;
    if (digit(q) && (!ctx.numericRun || nearHira)) value -= 2.5;
    if (kata(q) && !ctx.kanaRun) value -= 0.85;
  }
  if (kanji(c) && hira(q) && !candidate) value -= 1.2;
  if (digit(c) && nearDigit && !digit(q)) return -10;
  if (c === '×' && q.toLowerCase() === 'x') return -10;
  if (kata(c) && kata(q) && b.confidence > 0.65 && !candidate) value -= 0.42;
  if (nearLatin && latin(q) && !digit(q) && !digit(c)) value += 0.5;
  if (mark(q) && c !== 'っ' && hira(c) && b.confidence > 0.67) value -= 1.2;
  if (!b.scores && change) value += 0.18;
  if (nearLatin && change && latin(q)) value += 0.17;
  if (strong) value -= 0.55;
  if (mark(c) && !mark(q)) value += 0.25;
  return value - 0.65 * b.confidence - 1.9 * displacement;
}
function context(a, i, ps, j) {
  const neighbors = [top(a[i - 1]), top(a[i + 1])];
  for (const t of [ps[j - 1], ps[j + 1]])
    if (t && t.strength > 1.12 && Math.abs(t.mid - ps[j].mid) < 1.28 * t.side) neighbors.push(t.c);
  return {
    numericRun: neighbors.filter(latin).length >= 2,
    kanaRun: neighbors.filter(kata).length >= 2,
    nearDigit: neighbors.some(digit),
    nearLatin: neighbors.some(latin),
    nearKana: neighbors.some(kata),
    nearHira: neighbors.some(hira),
  };
}
export function fuse(line, cells, ps) {
  if (!ps.length || !cells.length) return cells;
  const d = ps[0].side;
  const out = [];
  const spans = cells.map(() => []);

  for (const [j, p] of ps.entries()) {
    if (p.c === '□') continue;
    let index = 0,
      best = 0;
    for (let i = 0; i < cells.length; i++) {
      const b = cells[i];
      const overlap = Math.min(end(b), right(p)) - Math.max(b.x, left(p));
      if (overlap > best) {
        index = i;
        best = overlap;
      }
    }
    if (best > 0.36 * Math.min(cells[index].width, p.width)) spans[index].push(j);
  }
  for (let i = 0; i < cells.length; i++) {
    let b = cells[i];
    const js = spans[i];
    if (!js.length) {
      out.push(b);
      continue;
    }
    const group = js.map((j) => ps[j]);
    const usable = group.filter((p) => p.strength > 1.1);
    if (
      usable.length >= 2 &&
      usable.every((p) => latin(p.c) || mark(p.c) || kata(p.c) || hira(p.c))
    ) {
      const support =
        usable.some((p) => digit(p.c)) ||
        (usable.some((p) => kata(p.c)) && (kata(top(cells[i - 1])) || kata(top(cells[i + 1])))) ||
        usable.every((p) => latin(p.c)) ||
        usable.some((p) => p.c === top(b));
      const val =
        mean(usable, (p) => p.strength) -
        (usable.some((p) => mark(p.c)) ? 0.85 : 0) -
        b.confidence * 0.79 +
        (support ? 0.45 : -0.42) -
        (kanji(top(b)) && b.confidence > 0.8 ? 1 : 0);

      if (
        val > 1.67 + (!support || (kanji(top(b)) && b.confidence > 0.55) ? 0.45 : 0) &&
        left(usable[0]) <= b.x + 0.24 * d &&
        right(usable.at(-1)) >= end(b) - 0.24 * d
      ) {
        let start = b.x;
        const parts = [];
        for (const [u, p] of usable.entries()) {
          const stop =
            u + 1 === usable.length ? end(b) : Math.round((right(p) + left(usable[u + 1])) / 2);
          if (stop > end(b) || stop - start < p.width * 0.5) break;
          const box = bounds(line, start, stop);
          if (!box || box.width < p.width * 0.28) break;
          parts.push(fromPeak(box, p));
          start = stop;
        }
        if (parts.length === usable.length) {
          out.push(...parts);
          continue;
        }
      }
    }
    const j = js.reduce((a, b) => (ps[b].strength > ps[a].strength ? b : a));
    const p = ps[j];
    if (
      Math.abs(p.mid - b.x - b.width / 2) < 0.31 * d &&
      p.width > b.width * 0.48 &&
      p.width < 1.85 * b.width
    ) {
      const value = score(b, p, context(cells, i, ps, j));
      if (value > 1.94 && p.strength > 0.88) b = promote(b, p.c, p);
    }
    out.push(b);
  }
  return out;
}
