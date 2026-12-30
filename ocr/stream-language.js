// Counts are fitted on training writers only. They never contain page IDs or writer IDs.
const clamp = (n, l, h) => Math.min(h, Math.max(l, n));
const token = (c) => c.normalize('NFKC').replace(/[0-9]/g, '0');
const kind = (c) =>
  /^[一-龯々]$/.test(c)
    ? 1
    : /^[ぁ-ゖ]$/.test(c)
      ? 2
      : /^[ァ-ヺー]$/.test(c)
        ? 3
        : /^[A-Za-z]$/.test(c)
          ? 4
          : /^\d$/.test(c)
            ? 5
            : 6;
export function openPhrases(raw) {
  if (raw.length < 4 || new DataView(raw.buffer, raw.byteOffset).getUint32(0) !== 0x4e474d31)
    throw Error('Bad language model');
  let pos = 4;
  function read() {
    let v = 0;
    for (let s = 0; s < 28; s += 7) {
      if (pos >= raw.length) throw Error('Truncated model');
      const a = raw[pos++];
      v |= (a & 127) << s;
      if (a < 128) return v;
    }
    throw Error('Invalid count');
  }
  let vocab = [''],
    total = 0;
  const counts = new Map(),
    degree = new Map();
  for (let k = 1; k <= 6; k++) {
    const next = [];
    for (const key of vocab) {
      let code = 0;
      const n = read();
      if (n) degree.set(key, n);
      for (let j = 0; j < n; j++) {
        code += read();
        if (code > 65535) throw Error('Invalid symbol');
        const word = key + String.fromCharCode(code),
          f = read() + 1;
        counts.set(word, f);
        if (k === 1) total += f;
        next.push(word);
      }
    }
    vocab = next;
  }
  if (pos !== raw.length || !total) throw Error('Bad model length');
  function value(prefix, c, opt) {
    const uni = ((counts.get(c) || 0) + 0.27) / (total + 500);
    let prob = uni;
    for (let i = 1; i <= prefix.length; i++) {
      const left = prefix.slice(-i);
      const n = counts.get(left);
      if (!n) break;
      const v = counts.get(left + c) || 0;
      const d = degree.get(left) || 0;
      const smooth = (opt.smooth || 1) * ((i === 1 ? 1.2 : 0.8) * d + (i === 1 ? 3 : 2.6));
      prob = (v + smooth * prob) / (n + smooth);
      if (!v) break;
    }
    let bonus = 0;
    if (opt.lexicon && opt.lex) {
      const tail = prefix + c;
      for (let k = 2; k <= tail.length; k++) {
        const word = tail.slice(-k),
          w = opt.lex.words.get(word);
        if (w !== undefined)
          bonus = Math.max(bonus, opt.lexicon * (0.55 + 0.08 * w + 0.45 * (k - 2)));
      }
    }
    return Math.log(prob) - (opt.discount ?? 0.6) * Math.log(uni) + bonus;
  }
  function revise(lines, direct, opts = {}, hints) {
    const rows = lines.map((l) => l.characters.length);
    const cells = lines.flatMap((l) => l.characters);
    // A line can have no peaks at all. Keep later rows aligned with their own evidence.
    const extra =
      hints &&
      rows.flatMap((size, i) =>
        hints[i]?.length === size ? hints[i] : Array.from({ length: size }, () => []),
      );
    if (cells.length < 2) return lines;
    const width = opts.width ?? 7,
      strength = opts.strength ?? 1;
    const keys = cells.map((c) => token(c.text));
    const alternatives = [];
    let paths = [{ score: 0, prefix: '' }];
    for (let i = 0; i < cells.length; i++) {
      const b = cells[i],
        first = keys[i],
        confidence = clamp(b.confidence, 0, 1);
      const items = new Map([[first, [b.text, 0]]]);
      const optical = extra?.[i] ?? [];
      const inputs = direct && optical.length ? optical : b.candidates.map((c) => [c, 0]);
      const reliable = direct ? confidence > 0.91 : confidence > 0.9985;
      const penalty = direct
        ? 1.36 + 2.8 * confidence
        : 0.55 + 2.15 * confidence + 1.7 * Math.max(0, Math.log(0.16 / (1.009 - confidence)));
      const own = optical.find(([c]) => c === b.text)?.[1] || 0;
      const visual = (c) => {
        if (direct || opts.optical === 0) return 0;
        const vote = optical.find(([q]) => q === c)?.[1] || 0;
        return (
          (opts.optical ?? 1) *
          ((own - vote) * 2.35 + (own > 0.035 ? 0.43 : 0) - (vote > 0.035 ? 0.52 : 0))
        );
      };
      if (!reliable) {
        for (const [j, [c, q]] of inputs.entries()) {
          const label = token(c);
          if (items.has(label) || c === '□' || label.length !== 1) continue;
          const same = kind(label) === kind(first);
          let cost;
          if (direct) {
            const diff = extra
              ? Math.max(0, Math.log((confidence + 0.005) / (q + 0.005)))
              : 0.38 * j;
            cost = penalty + 1.25 * diff + 0.23 * j;
          } else {
            cost = Math.max(0.4, penalty + 1.02 * j + visual(c));
          }
          if (!same)
            cost += first === '□' ? -0.76 : kind(first) >= 4 || kind(label) >= 4 ? 2.15 : 1.1;
          if (cost < 13 * strength) items.set(label, [c, cost]);
        }
      }
      if (!reliable && !direct && opts.optical !== 0) {
        for (const [c, q] of optical) {
          const key = token(c);
          if (items.has(key) || q < 0.005 || c === '□' || key.length !== 1) continue;
          const cost =
            penalty +
            3.45 +
            0.75 * Math.max(0, Math.log(0.35 / q)) +
            visual(c) +
            (kind(key) === kind(first) ? 0 : 1.3);
          if (cost < 12 * strength) items.set(key, [c, cost]);
        }
      }
      // Use the image to propose alternatives. The context model can only score them.
      const stroke = opts.shapes?.[i];
      const cloze = opts.cloze?.[i];
      if (!reliable && stroke && opts.image) {
        const best = stroke.scores[0],
          margin = best - stroke.scores[1];
        const quality = clamp((best - 3.6) * 0.47, 0, 1) * (0.69 + 0.31 * Math.min(1, margin));
        if (quality > 0.2 && opts.allow !== false) {
          for (const [j, c] of stroke.labels.entries()) {
            const label = token(c);
            if (
              items.has(label) ||
              label.length !== 1 ||
              kind(label) > 3 ||
              best - stroke.scores[j] > 3.8
            )
              continue;
            const diff = kind(first) === kind(label) ? 0 : kind(first) > 3 ? 2.25 : 1.4;
            items.set(label, [c, penalty + (opts.price ?? 4.1) + 0.47 * j + diff + visual(c)]);
          }
        }
        const loss = (c) => Math.min(4.8, best - (stroke.get(c) ?? best - 2.15));
        const old = loss(b.text);
        for (const item of items.values()) {
          const c = item[0];
          const delta = old - loss(c);
          item[1] -= opts.image * quality * delta * (kind(c) >= 4 || kind(first) >= 4 ? 0.25 : 1);
        }
      }
      if (!reliable && cloze && opts.neural) {
        const score = (c) => cloze(c, opts.frequency ?? 0.75) ?? -0.85;
        const base = score(b.text);
        for (const [key, item] of items) {
          if (key === first) continue;
          const lift = clamp(score(item[0]) - base, -7, 7);
          item[1] -= opts.neural * lift * (kind(first) > 3 || kind(key) > 3 ? 0.55 : 1);
        }
      }
      // Retain diverse alternatives for manual correction. Original beam
      // scores are untouched. Do not substitute normalized digits here.
      const ranks = new Map();
      function propose(c, score) {
        if (c === '□' || !c || c.length !== 1) return;
        ranks.set(c, Math.max(score, ranks.get(c) ?? -Infinity));
      }
      for (const [j, c] of b.candidates.entries()) propose(c, 4.5 - j * 0.84);
      for (const [j, [c, q]] of optical.entries()) {
        if (q >= 0.006) propose(c, 3.6 + 0.4 * Math.log(q + 0.005) - 0.26 * j);
      }
      if (stroke) {
        for (const [j, c] of stroke.labels.entries()) {
          if (stroke.scores[j] > 2.8 && stroke.scores[0] - stroke.scores[j] < 3.2)
            propose(c, 2.85 - 0.46 * j);
        }
      }
      alternatives.push([...ranks].sort((a, b) => b[1] - a[1]).map((x) => x[0]));
      const byKey = new Map();
      for (const prev of paths) {
        for (const [key, [c, cost]] of items) {
          const prefix = (prev.prefix + key).slice(-5);
          const score = prev.score + strength * value(prev.prefix, key, opts) - cost;
          if (score > (byKey.get(prefix)?.score ?? -Infinity))
            byKey.set(prefix, { score, prefix, c, prev });
        }
      }
      paths = Array.from(byKey.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, width);
    }
    let best = paths[0];
    for (let i = cells.length - 1; i >= 0; i--, best = best.prev) {
      const cell = cells[i],
        text = best.c;
      cells[i] = {
        ...cell,
        text,
        candidates: [text, ...alternatives[i].filter((c) => c !== text)].slice(0, 5),
      };
    }
    let p = 0;
    return rows.map((n) => {
      const characters = cells.slice(p, (p += n));
      return { text: characters.map((c) => c.text).join(''), characters };
    });
  }
  revise.value = value;
  revise.counts = counts;
  revise.total = total;
  return revise;
}
