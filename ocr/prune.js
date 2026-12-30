function median(values) {
  values.sort((a, b) => a - b);
  const m = values.length >> 1;
  return values.length % 2 ? values[m] : (values[m] + values[m - 1]) / 2;
}
export function pruneSpurious(page, gray, w, h) {
  let changed = false;
  const vertical = page.vertical;
  const lines = page.lines.map((l) => {
    const xs = l.characters;
    if (xs.length < 4 || !l.text.includes('、')) return l;
    const side = median(xs.map((z) => Math.max(z.box.width, z.box.height)));
    if (!(side >= 8)) return l;
    const characters = xs.filter((c, j) => {
      if (c.text !== '、' || c.confidence > 0.92) return true;
      const { x, y, width: a, height: b } = c.box;
      if (x < 0 || y < 0 || x + a > w || y + b > h || a * b > 60000 || Math.max(a, b) < 0.58 * side)
        return true;
      let lo = 255,
        hi = 0,
        sum = 0;
      for (let p = y; p < y + b; p++)
        for (let t = x; t < x + a; t++) {
          const v = gray[p * w + t];
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
          sum += v;
        }
      let first = Infinity,
        last = -Infinity;
      const dark = sum * 2 >= a * b * (lo + hi),
        cut = (hi - lo) * 0.42;
      for (let p = 0; p < b; p++)
        for (let t = 0; t < a; t++) {
          const v = gray[(p + y) * w + x + t];
          if ((dark ? hi - v : v - lo) <= cut) continue;
          const z = vertical ? t : p;
          first = Math.min(z, first);
          last = Math.max(z, last);
        }
      const across = (last - first + 1) / side;
      const prev = xs[j - 1]?.text ?? '',
        next = xs[j + 1]?.text ?? '';
      const isHan = (c) => /^[一-龯々]$/.test(c);
      const badEnd = !next && isHan(prev);
      const interior = isHan(prev) && isHan(next);

      // A comma occupying most of the row height next to a compound
      // or after a full stop is often a fragment of an adjacent stroke.
      return across <= 0.72 || !(badEnd || interior || prev === '。');
    });
    if (characters.length === xs.length || !characters.length) return l;
    changed = true;
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return changed ? { ...page, lines, text: lines.map((l) => l.text).join('\n') } : page;
}
