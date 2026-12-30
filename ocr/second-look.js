// Inspect agreements only. Both readers can prefer the same visually
// similar symbol. A replacement must have image support and survive
// independent language checks on the original output.
const symbol = (c) => c.normalize('NFKC').replace(/\d/g, '0');
const kind = (c) =>
  /^[一-龯々]$/.test(c)
    ? 1
    : /^[ぁ-ゖ]$/.test(c)
      ? 2
      : /^[ァ-ヺー]$/.test(c)
        ? 3
        : /^[a-zA-Z]$/.test(c)
          ? 4
          : 0;
export function agreement(page, pairs, lex, revise, review) {
  if (!review || !review.inspect || !page.text || page.text.length > 4096) return page;
  const { window, inspect, gray, w, h } = review;
  const paired = new Map();
  for (const [a, b] of pairs)
    if (a?.box && b?.box && a.text === b.text) {
      paired.set(a.box, [a, b]);
      paired.set(b.box, [a, b]);
    }
  const cells = page.lines.flatMap((l) => l.characters);
  const source = cells.map((c) => symbol(c.text)).join('');
  if (source.length !== cells.length) return page;
  const subset = [];
  for (const [j, cell] of cells.entries()) {
    const pair = paired.get(cell.box);
    if (pair && pair[0].text === cell.text && kind(cell.text)) subset.push([j, cell, ...pair]);
  }
  if (!subset.length) return page;
  const context = window(cells);
  const first = inspect(
    gray,
    w,
    h,
    subset.map((item) => item[1]),
  );
  const other = inspect(
    gray,
    w,
    h,
    subset.map(([, cell, a, b]) => (cell.box === a.box ? b : a)),
  );
  const { counts } = revise;
  const changes = new Map();
  for (const [i, [j, cell, a, b]] of subset.entries()) {
    const original = cell.text,
      k = kind(original);
    const pre = source.slice(Math.max(0, j - 5), j),
      post = source.slice(j + 1, j + 6);
    function potential(c) {
      const uni = Math.log((counts.get(c) || 0) + 0.27);
      let prefix = pre,
        sum = 0;
      for (const s of c + post) {
        sum += revise.value(prefix, s, { discount: 0.7 });
        prefix = (prefix + s).slice(-5);
      }
      let str = 0,
        left = 0,
        right = 0;
      for (let l = 0; l <= pre.length; l++) {
        const head = pre.slice(pre.length - l) + c;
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
      function view(m) {
        const peak = m.scores[0],
          diff = Math.min(7, peak - (m.get(c) ?? peak - 3.2));
        return -diff * Math.min(1, Math.max(0, (peak - 2) / 4));
      }
      return (
        0.38 * sum +
        0.55 * str +
        0.18 * (left + right) -
        (uni < 0 ? 0.55 : 0) +
        0.4 * (context[j](c, 0.86) ?? -1) +
        0.225 * view(first[i]) +
        0.16 * view(other[i])
      );
    }
    const base = potential(original);
    let best = 4,
      text = original;
    const letters = new Set([
      ...a.candidates,
      ...b.candidates,
      ...first[i].labels.slice(0, 5),
      ...other[i].labels.slice(0, 5),
    ]);
    for (const c of letters) {
      const s = kind(c);
      if (!s || c === original) continue;
      const ra = a.candidates.indexOf(c),
        rb = b.candidates.indexOf(c),
        rank = Math.min(ra < 0 ? 5 : ra, rb < 0 ? 5 : rb);
      const penalty =
        0.45 * rank -
        0.47 * Math.log(1.003 - a.confidence) +
        0.85 * b.confidence +
        1.3 * Number(k !== s) -
        1.2 * Number(ra >= 0 && rb >= 0) -
        1.4 * Number(c.normalize('NFD')[0] === original.normalize('NFD')[0]) -
        0.55 * Number(k === 1 && s === 1) +
        0.7 * Number(k === 4 || s === 4);
      const gain = potential(c) - base - penalty;
      if (gain > best) {
        best = gain;
        text = c;
      }
    }
    if (text !== original)
      changes.set(cell, {
        ...cell,
        text,
        candidates: [text, ...cell.candidates.filter((q) => q !== text)].slice(0, 5),
      });
  }
  if (!changes.size) return page;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => changes.get(c) ?? c);
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
