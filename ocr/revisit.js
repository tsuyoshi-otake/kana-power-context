import { normalize } from '../web/image.js';
const kan = (c) => /^[一-龯々]$/.test(c);

export function retile(c, gray, w, h, wide) {
  const { x, y, width: a, height: b } = c.box;
  if (a < 5 || b < 5 || a * b > 80000 || x < 0 || y < 0 || x + a > w || y + b > h) return null;
  const extra = wide ? Math.round(Math.min(a, b) * 0.12) : 0;
  const x0 = Math.max(0, x - extra),
    y0 = Math.max(0, y - extra);
  const width = Math.min(w, x + a + extra) - x0,
    height = Math.min(h, y + b + extra) - y0;
  let lo = 255,
    hi = 0,
    total = 0;
  const ink = new Uint8Array(width * height);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const z = gray[(j + y0) * w + x0 + i];
      total += z;
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
    }
  if (hi - lo < 8) return null;
  const dark = total * 2 >= width * height * (hi + lo),
    cut = (wide ? 0.41 : 0.31) * (hi - lo);
  const cols = new Int32Array(width),
    rows = new Int32Array(height);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const z = gray[(j + y0) * w + x0 + i];
      if ((dark ? hi - z : z - lo) >= cut) {
        ink[j * width + i] = 255;
        cols[i]++;
        rows[j]++;
      }
    }
  function trim(s, e, n) {
    let a = s,
      b = e;
    if (wide) {
      for (let i = s - 1; i >= 0; i--) {
        if (!n[i]) break;
        a = i;
      }
      for (let i = e; i < n.length; i++) {
        if (!n[i]) break;
        b = i + 1;
      }
    }
    while (a < b && n[a] === 0) a++;
    while (a < b && n[b - 1] === 0) b--;
    return [a, b];
  }
  const [l, r] = trim(x - x0, x - x0 + a, cols),
    [t, d] = trim(y - y0, y - y0 + b, rows);
  if (r - l < 4 || d - t < 4) return null;
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) if (i < l || i >= r || j < t || j >= d) ink[j * width + i] = 0;
  const v = normalize(ink, width, height);
  if (!v) return null;
  if (wide) {
    const z = v.big;
    const adjusted = z.slice();
    // Dense strokes are thinned slightly, thin strokes are reinforced.
    let sum = 0;
    for (const b of z) sum += b;
    const amt = Math.max(-0.6, Math.min(0.78, (590 - sum / 255) / 440));
    for (let k = 65; k < 4031; k++) {
      const op = amt > 0 ? Math.max : Math.min;
      adjusted[k] =
        z[k] + Math.abs(amt) * (op(z[k], z[k - 1], z[k + 1], z[k + 64], z[k - 64]) - z[k]);
    }
    v.big = adjusted;
  }
  return { box: { x: x0 + l, y: y0 + t, width: r - l, height: d - t }, big: v.big };
}
export function top(logit, labels) {
  const best = [];
  for (let j = 0; j < 6540; j++) {
    if (best.length >= 20 && logit[j] <= logit[best[19]]) continue;
    let k = best.length;
    while (k > 0 && logit[j] > logit[best[k - 1]]) k--;
    best.splice(k, 0, j);
    if (best.length > 20) best.pop();
  }
  return best.map((j) => labels[j]);
}
// Two independent ink cutoffs, with a wider crop along connected strokes.
// Neither view can add or delete a character. Only a Han glyph can replace a Han glyph.
export function revisit(page, props) {
  const { gray, w, h, peaks, inspect, window, gaps, revise, lex } = props;
  if (page.vertical || !peaks || !page.text || page.text.length > 2500) return page;
  const cells = page.lines.flatMap((l) => l.characters);
  const source = cells.map((c) => c.text.normalize('NFKC').replace(/\d/g, '0')).join('');
  if (source.length !== cells.length) return page;
  const subset = [];
  for (let j = 0; j < cells.length && subset.length < 256; j++) {
    const c = cells[j];
    if (!kan(c.text) || c.confidence > 0.975) continue;
    const a = retile(c, gray, w, h, false);
    if (!a) continue;
    const b = retile(c, gray, w, h, true) ?? a;
    subset.push({ c, j, a, b });
  }
  if (!subset.length) return page;
  const context = window(cells),
    gap = gaps(cells),
    idx = new Map(peaks.labels.map((t, i) => [t, i]));
  const views = inspect(
    gray,
    w,
    h,
    subset.flatMap(({ c, a, b }) => [c, a, b]),
  );
  const { counts } = revise;
  const changes = new Map();
  subset.forEach(({ j, c, a, b }, i) => {
    const z1 = peaks.scan(a.big),
      z2 = peaks.scan(b.big);
    const t1 = top(z1, peaks.labels),
      t2 = top(z2, peaks.labels);
    const item = views.slice(i * 3, i * 3 + 3);
    const candidates = new Set([...c.candidates, ...t1, ...t2, ...item.flatMap((x) => x.labels)]);
    const pre = source.slice(Math.max(0, j - 5), j),
      post = source.slice(j + 1, j + 6);

    const limits = [z1[idx.get(t1[0])], z2[idx.get(t2[0])], ...item.map((x) => x.scores[0])];
    const cnn = clamp((limits[0] + limits[1] - 6) / 12, 0, 1);
    const hog = clamp((limits[2] - 2) / 5, 0, 1);
    const options = [];

    for (const letter of candidates) {
      if (!kan(letter)) continue;
      const uni = Math.log((counts.get(letter) || 0) + 0.27);
      let sum = 0,
        prefix = pre;
      for (const s of letter + post) {
        sum += revise.value(prefix, s, { discount: 0.7 });
        prefix = (prefix + s).slice(-5);
      }
      let str = 0,
        left = 0,
        right = 0;
      for (let l = 0; l <= pre.length; l++) {
        const head = pre.slice(pre.length - l) + letter;
        for (let r = l ? 0 : 1; r <= Math.min(5 - l, post.length); r++) {
          const word = head + post.slice(0, r),
            rank = lex.words.get(word),
            n = counts.get(word);
          if (rank !== undefined) str = Math.max(str, 1.2 + 0.24 * rank + 2.1 * (l + r - 1));
          if (n && (!l || !r)) {
            const v = Math.log(n + 0.5) + 1.9 * (l + r - 1) - 0.5 * uni;
            if (r) right = Math.max(right, v);
            else left = Math.max(left, v);
          }
        }
      }
      const gs = gap[j](letter);
      const values = [z1[idx.get(letter)], z2[idx.get(letter)], ...item.map((x) => x.get(letter))];
      const margins = values.map((x, t) => (x == null ? -3 : clamp(x - limits[t], -9, 0)));
      const deep = 0.5 * (margins[0] + margins[1]) * cnn;
      const edge = ((margins[2] + margins[3] + margins[4]) / 3) * hog;
      const rank = c.candidates.indexOf(letter);
      const language =
        0.11 * Math.max(-30, sum) +
        0.63 * str +
        0.1 * (left + right) +
        0.13 * (context[j](letter, 0.86) ?? -1) +
        0.1 * (gs ? gs[0] - 0.75 * gs[1] : -2);
      const prior =
        rank === 0
          ? 0.5 - 0.45 * Math.log(1.001 - c.confidence) + 0.3 * Math.log(0.03 + c.confidence)
          : -0.36 * (rank < 0 ? 4 : rank);
      options.push({
        letter,
        rank,
        score: 0.48 * deep + 0.27 * edge + language + prior - (uni < 0 ? 0.26 : 0),
      });
    }
    const original = options.find((x) => x.letter === c.text);
    if (!original) return;
    options.sort((a, b) => b.score - a.score);
    const best = options[0];
    // Keep the original character next to numbers. The alternatives can still be inspected.
    const numeric = /[0-9]/.test(source[j - 1]) || /[0-9]/.test(source[j + 1]);
    const text = numeric ? c.text : best.letter;
    const pool = new Map(c.candidates.map((letter, k) => [letter, original.score - 2.5 - 0.4 * k]));
    for (const { letter, score, rank } of options) {
      if (rank >= 0 || score > best.score - 7)
        pool.set(letter, score + (rank >= 0 ? 0.6 * (5 - rank) : 0));
    }
    const ordered = [...pool.keys()].sort((a, b) => pool.get(b) - pool.get(a));
    const shortlist = [text, ...ordered.filter((x) => x !== text)].slice(0, 5);
    if (shortlist.join('') !== c.candidates.join(''))
      changes.set(c, { ...c, text, candidates: shortlist });
  });
  if (!changes.size) return page;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => changes.get(c) ?? c);
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
