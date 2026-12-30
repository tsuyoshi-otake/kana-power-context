// The visual reader, sequence reader and lexical model use different
// scales. Compare *differences* at a single image location. The position
// key prevents a vote surviving a split, merge or replaced character.
const key = ({ box: b }) => [b.x, b.y, b.width, b.height].join('/');
const flatten = (p) => p.lines.flatMap((l) => l.characters);
function score(f) {
  const [
    ,
    ,
    rank,
    plain,
    line,
    near,
    shape,
    peak,
    found,
    first,
    focus,
    votes,
    hog,
    top,
    ,
    word,
    length,
    pair,
    ,
    grams,
    ,
    language,
    freq,
  ] = f;
  return (
    1.95 * rank +
    0.6 * plain +
    0.9 * line +
    0.4 * near +
    0.23 * shape +
    0.1 * peak +
    0.13 * found +
    0.24 * first +
    0.19 * focus +
    0.11 * votes +
    0.18 * hog +
    0.19 * top +
    0.31 * word +
    0.24 * length +
    0.25 * pair +
    0.12 * grams +
    0.07 * language -
    0.15 * freq
  );
}
export function evidence(page, initial, visual) {
  if (!visual?.length || !page.text || page.vertical !== initial.vertical) return page;
  const units = flatten(initial),
    byBox = new Map();
  for (const { i, row } of visual) {
    const glyph = units[i];
    if (glyph && glyph.text === row[0]?.[0]) byBox.set(key(glyph), row);
  }
  let changed = false;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => {
      const group = byBox.get(key(c));
      if (!group || group[0][0] !== c.text || c.confidence >= 0.99) return c;
      let lead = score(group[0][1]),
        best = lead,
        choice;
      for (let i = 1; i < group.length; i++) {
        const [t, f] = group[i];
        if (!f[14] || !(f[8] || f[11] || f[5] || f[13])) continue;
        const v = score(f);
        if (v > best) {
          best = v;
          choice = t;
        }
      }
      if (!choice) return c;
      const diff = best - lead;
      const swap = diff > 2.8 && c.candidates.includes(choice);
      if (!swap && (diff < 1.4 || c.candidates.indexOf(choice) === 1)) return c;
      const t = swap ? choice : c.text;
      const candidates = [...new Set([t, choice, c.text, ...c.candidates])].slice(0, 5);
      changed = true;
      return {
        ...c,
        text: t,
        candidates,
        confidence: swap ? Math.min(0.62, c.confidence) : c.confidence,
      };
    });
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return changed ? { ...page, lines, text: lines.map((l) => l.text).join('\n') } : page;
}
