const center = (b, v) => (v ? b.y + b.height * 0.5 : b.x + b.width * 0.5);
const start = (b, v) => (v ? b.y : b.x);
const size = (b, v) => (v ? b.height : b.width);
const mark = (s) => /^[\p{Script=Han}ぁ-んァ-ヴー々]$/u.test(s);
const clean = (c) => c.normalize('NFKC').replace(/[0-9]/g, '0');
export function near(line, scans, v) {
  const boxes = line.characters.map((c) => c.box);
  if (!boxes.length) return null;
  let top = 0.32,
    best = null;
  for (const s of scans) {
    if (s.vertical !== v) continue;
    const l = start(s.box, v),
      r = l + size(s.box, v),
      across = size(s.box, !v) / 2;
    let total = 0;
    for (const b of boxes) {
      const x = center(b, v),
        y = center(b, !v),
        dy = Math.abs(y - center(s.box, !v));
      if (x < l - 0.22 * s.side || x > r + 0.22 * s.side || dy > across + 0.22 * s.side) continue;
      total += 1 - (0.48 * dy) / (across + 0.3 * s.side);
    }
    const score = total / boxes.length;
    if (score > top) {
      top = score;
      best = s;
    }
  }
  return best;
}
export function gather(views, x, side) {
  const votes = new Map();
  for (const events of views) {
    let best = null,
      weight = 0;
    for (const p of events) {
      const d = Math.abs(p.mid - x) / side;
      if (d > 0.48) continue;
      const w =
        Math.exp(-7 * d * d) *
        Math.min(1, p.strength / 1.33) *
        Math.min(1, Math.pow(p.prob * 1.6, 0.47));
      if (w > weight) {
        best = p;
        weight = w;
      }
    }
    if (best) {
      for (const [c, d] of best.ranks) {
        const a = votes.get(c) ?? { c, z: 0, peak: 0, n: 0, mid: 0 };
        const z = weight * Math.exp(0.63 * d);
        a.z += z;
        a.mid += z * best.mid;
        a.n += Number(d === 0);
        a.peak = Math.max(a.peak, z);
        votes.set(c, a);
      }
    }
  }
  return [...votes.values()].sort((a, b) => b.z - a.z).slice(0, 10);
}
function language(pre, post, c, lex, revise) {
  let score = 0,
    word = 0,
    chain = 0,
    x = pre;
  for (const t of c + post) {
    score += revise.value(x, t, { discount: 0.72 });
    x = (x + t).slice(-5);
  }
  for (let i = 0; i <= pre.length; i++)
    for (let j = i ? 0 : 1; j <= Math.min(5 - i, post.length); j++) {
      const u = pre.slice(pre.length - i) + c + post.slice(0, j);
      const rank = lex.words.get(u),
        count = revise.counts.get(u);
      if (rank !== undefined) word = Math.max(word, 1.2 + 0.24 * rank + 2.1 * (i + j - 1));
      if (count) chain = Math.max(chain, 1.4 * (i + j - 1) + Math.log(count + 0.5));
    }
  return [score, word, chain];
}
export function evidence(page, scans, lex, revise, gaps) {
  const v = page.vertical,
    list = page.lines.flatMap((l) => l.characters);
  if (!list.length || list.length > 4096) return [];
  const input = list.map((c) => clean(c.text)).join('');
  if (input.length !== list.length) return [];
  const gap = gaps(list);
  const result = [];
  let offset = 0;
  for (const [i, l] of page.lines.entries()) {
    const s = near(l, scans, v),
      cells = l.characters;
    if (s)
      for (const [j, c] of cells.entries()) {
        const k = offset + j,
          mid = center(c.box, v) - start(s.box, v);
        const votes = gather(s.views, mid, s.side);
        if (!votes.length || !mark(c.text)) continue;
        const others = votes.filter((u) => u.c !== c.text && mark(u.c) && u.z > 0.018);
        if (!others.length) continue;
        const pre = input.slice(Math.max(0, k - 5), k),
          post = input.slice(k + 1, k + 6);
        function values(u) {
          const y = gap[k](u.c);
          return [
            u.c,
            u.z,
            u.peak,
            u.n,
            c.candidates.indexOf(u.c),
            ...language(pre, post, u.c, lex, revise),
            y ? y[0] - 0.69 * y[1] : 0,
          ];
        }
        const orig = votes.find((z) => z.c === c.text) ?? { c: c.text, z: 0, peak: 0, n: 0 };
        result.push([i, j, c.confidence, values(orig), others.slice(0, 5).map(values)]);
      }
    offset += l.characters.length;
  }
  return result;
}

export function between(page, scans, lex, revise, gaps) {
  const v = page.vertical,
    list = page.lines.flatMap((l) => l.characters);
  if (!list.length || list.length > 4096) return [];
  const input = list.map((c) => clean(c.text)).join('');
  if (input.length !== list.length) return [];
  const gap = gaps(list.concat([null]).flatMap((c) => [null, c]));
  const result = [];
  let offset = 0;
  for (const [i, l] of page.lines.entries()) {
    const s = near(l, scans, v),
      cells = l.characters;
    if (s && cells.length > 1) {
      const origin = start(s.box, v),
        unit = s.side,
        axis = (b) => center(b, v) - origin;
      for (let j = 0; j <= cells.length; j++) {
        const prev = cells[j - 1],
          next = cells[j],
          k = offset + j;
        const a = prev ? axis(prev.box) : Math.min(-0.5 * unit, axis(next.box) - 0.55 * unit);
        const b = next
          ? axis(next.box)
          : Math.max(size(s.box, v) + 0.5 * unit, axis(prev.box) + 0.55 * unit);
        if (b - a < 0.71 * unit || b - a > 5.5 * unit) continue;
        const pre = input.slice(Math.max(0, k - 5), k),
          post = input.slice(k, k + 5);
        const [base] = language(pre, post, '', lex, revise);
        const pool = new Map();
        for (const row of s.views)
          for (const e of row) {
            if (
              e.mid < a + 0.32 * unit ||
              e.mid > b - 0.32 * unit ||
              e.strength < 0.62 ||
              e.prob < 0.024
            )
              continue;
            const items = gather(s.views, e.mid, unit);
            for (const z of items.slice(0, 4)) {
              if (z.z < 0.065 || (!mark(z.c) && !/[、。]/.test(z.c))) continue;
              const m = z.mid / z.z;
              const x1 = (m - a) / unit,
                x2 = (b - m) / unit;
              if (Math.min(x1, x2) < 0.32 || Math.max(x1, x2) > 2.34) continue;
              const c = z.c;
              const opt = pool.get(c);
              if (opt && opt[1] >= z.z) continue;
              const [u, word, chain] = language(pre, post, c, lex, revise);
              const y = gap[2 * k](c);
              const lft = prev ? (m + origin - start(prev.box, v) - size(prev.box, v)) / unit : 0.5;
              const rgt = next ? (start(next.box, v) - m - origin) / unit : 0.5;
              const shared = Number(c === prev?.text || c === next?.text);
              pool.set(c, [
                c,
                z.z,
                z.peak,
                z.n,
                x1,
                x2,
                lft,
                rgt,
                shared,
                u - base,
                word,
                chain,
                y ? y[0] - 0.69 * y[1] : 0,
                m + origin,
                unit,
              ]);
            }
          }
        if (pool.size) result.push([i, j, [...pool.values()]]);
      }
    }
    offset += cells.length;
  }
  return result;
}

// Leave the original first choice in place when the evidence is ambiguous.
// Lower alternatives can be useful to a human editor even with a weak margin.
export function restoreCandidates(page, scans, lex, revise, gaps) {
  const rows = evidence(page, scans, lex, revise, gaps),
    changes = new Map();
  for (const [i, j, confidence, orig, options] of rows) {
    const cell = page.lines[i].characters[j];
    const clamp = (x) => Math.max(-8, Math.min(8, x));
    const pool = new Map(cell.candidates.map((c, k) => [c, k === 0 ? 0 : -1.4 - k * 0.68]));
    for (const alt of options) {
      const [c, z, p, n, rank] = alt;
      const optic =
        0.98 * Math.log((z + 0.09) / (orig[1] + 0.09)) +
        0.45 * (n - orig[3]) +
        0.66 * (p - orig[2]);
      const text =
        0.63 * clamp(alt[5] - orig[5]) +
        0.48 * (alt[6] - orig[6]) +
        0.17 * clamp(alt[8] - orig[8]) +
        0.11 * clamp(alt[7] - orig[7]);
      const prior = 1.1 * Math.log(1.003 - Math.min(1, confidence)) - 1.6 * confidence;
      const margin = 0.45 * optic + text + prior + (rank > 0 ? 1.6 - 0.25 * rank : 0);
      if (rank < 0 && z < 0.24) continue;
      pool.set(c, Math.max(pool.get(c) ?? -20, margin - 3.3));
    }
    const selected = [...pool]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map((x) => x[0]);
    if (selected.join('') !== cell.candidates.join('')) {
      changes.set(cell, {
        ...cell,
        text: selected[0],
        candidates: selected,
        confidence: selected[0] === cell.text ? confidence : Math.min(0.51, confidence),
      });
    }
  }
  if (!changes.size) return page;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => changes.get(c) ?? c);
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}

export function restoreSlots(page, scans, lex, revise, gaps, w, h) {
  const proposals = between(page, scans, lex, revise, gaps),
    v = page.vertical;
  const edits = new Map();
  for (const [i, j, options] of proposals) {
    const line = page.lines[i],
      cells = line.characters;
    const left = cells[j - 1],
      right = cells[j];
    if ([left, right].some((c) => c && /[A-Za-z0-9]/.test(c.text))) continue;
    const scored = [];
    for (const a of options) {
      const [c, z, p, n, x1, x2, g1, g2, same, lm, word, , gap, mid, unit] = a;
      const edge = !left || !right;
      const value =
        1.6 * Math.log(0.2 + z) +
        0.42 * n +
        0.5 * p +
        0.59 * lm +
        0.27 * word +
        0.33 * gap +
        3 * Math.min(1, x1, x2) +
        2.45 * Math.min(0.36, g1, g2) -
        0.82 * edge -
        1.6 * same;
      if (!Number.isFinite(value)) continue;
      scored.push({ c, value, mid, unit, z });
    }
    scored.sort((a, b) => b.value - a.value);
    const top = scored[0];
    if (!top || top.value < 7 || top.z < 0.3) continue;
    const { mid, unit } = top;
    const limit = v ? h : w,
      across = v ? w : h;
    const anchors = [left, right].filter(Boolean);
    const baseline = anchors.reduce((a, q) => a + center(q.box, !v), 0) / anchors.length;
    const a = Math.max(
      0,
      Math.round(Math.max(mid - 0.46 * unit, left ? (mid + center(left.box, v)) / 2 : 0)),
    );
    const b = Math.min(
      limit,
      Math.round(Math.min(mid + 0.46 * unit, right ? (mid + center(right.box, v)) / 2 : limit)),
    );
    const y = Math.max(0, Math.round(baseline - unit * 0.5)),
      bottom = Math.min(across, Math.round(baseline + unit * 0.5));
    if (b - a < 3 || bottom - y < 3) continue;
    const box = v
      ? { y: a, x: y, height: b - a, width: bottom - y }
      : { x: a, y, width: b - a, height: bottom - y };
    if (!edits.has(i)) edits.set(i, []);
    edits
      .get(i)
      .push([
        j,
        {
          box,
          plain: top.c,
          text: top.c,
          confidence: 0.4,
          candidates: scored.slice(0, 5).map((t) => t.c),
        },
      ]);
  }
  if (!edits.size) return page;
  const lines = page.lines.map((line, i) => {
    const positions = edits.get(i);
    if (!positions || positions.length > Math.max(2, line.characters.length * 0.18)) return line;
    const characters = line.characters.slice();
    for (const [j, cell] of positions.reverse()) characters.splice(j, 0, cell);
    return { ...line, characters, text: characters.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
