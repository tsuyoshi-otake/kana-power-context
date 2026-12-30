// Small writer-separated text prior. Han, Latin and digits map to script
// classes. A window cannot introduce a character missing from the optics.
const token = (c) => {
  const n = c.codePointAt(0);
  if (n >= 0x3400 && n <= 0x9fff) return 1;
  if (n >= 65 && n <= 90) return 2;
  if (n >= 97 && n <= 122) return 3;
  if (n >= 48 && n <= 57) return 4;
  if (n >= 0x3041 && n <= 0x30fe) return n - 0x3041 + 10;
  const i = '。、・「」,.()[]{}=+-×/?!:%'.indexOf(c);
  return i >= 0 ? 205 + i : 5;
};
export function language(bytes) {
  const counts = new Map();
  if (bytes.length !== 16200) throw Error('Bad text counts');
  for (let i = 0; i < bytes.length; i += 4) {
    const k = bytes[i] + bytes[i + 1] * 256 + bytes[i + 2] * 65536;
    counts.set(k, Math.expm1(bytes[i + 3] / 24));
  }
  const n = (k) => counts.get(k) ?? 0;
  const p = (a, b) => Math.log((n(256 * a + b) + 4) / Math.sqrt((n(a) + 40) * (n(b) + 40)));
  const q = (a, b, c) =>
    Math.log(
      (n(65536 * a + 256 * b + c) + 2) / Math.sqrt((n(256 * a + b) + 16) * (n(256 * b + c) + 16)),
    );
  return (path, pair, strength) => {
    const items = path.filter((e) => e.list[0].c);
    const tops = items.map((e) => e.list[0].c),
      seq = tops.map(token);
    for (let i = 0; i < items.length; i++) {
      const e = items[i];
      if (e.list.length < 2) continue;
      const l = seq[i - 1] ?? 6,
        r = seq[i + 1] ?? 7;
      const score = (c) => {
        const k = token(c);
        let v = p(l, k) + p(k, r);
        let tri = q(l, k, r);
        if (i > 0) tri += 0.58 * q(seq[i - 2] ?? 6, l, k);
        if (i + 1 < seq.length) tri += 0.58 * q(k, r, seq[i + 2] ?? 7);
        const prev = tops[i - 1] ?? '',
          next = tops[i + 1] ?? '';
        const word = (i ? pair(prev, c) : 0) + (i + 1 < items.length ? pair(c, next) : 0);
        const common = pair('', c);
        return 0.53 * v + 0.35 * tri + 0.75 * word - 0.24 * common;
      };
      const z = e.list[0].score,
        base = score(tops[i]);
      const list = e.list.map((o) => {
        if (!o.c || o.c === tops[i] || z - o.score > 5.25) return o;
        const change = Math.max(-4.4, Math.min(4.4, score(o.c) - base));
        return { c: o.c, score: o.score + strength * change };
      });
      list.sort((a, b) => b.score - a.score);
      const delta = z - list[0].score;
      e.list = list.map((o) => ({ c: o.c, score: o.score + delta }));
    }
  };
}
