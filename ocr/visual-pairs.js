const han = (c) => /^[一-龯]$/.test(c);

// A pair of strong visual alternatives can reveal a compound hidden by
// an incorrect but very frequent one. Re-read only disputed Han slots.
export function recoverPairs(page, { gray, w, h, peaks, retile, lex, revise }) {
  if (!peaks || !retile || !page.text || page.text.length > 2500) return page;
  const cells = page.lines.flatMap((l) => l.characters);
  const lineIDs = page.lines.flatMap((l, n) => l.characters.map(() => n));
  const chars = cells.map((c) => c.text.normalize('NFKC').replace(/\d/g, '0'));
  const options = new Map();
  for (const [i, c] of cells.entries()) {
    const alt = c.candidates[1];
    if (
      !han(c.text) ||
      !han(alt) ||
      c.plain !== alt ||
      chars[i - 1] === '0' ||
      chars[i + 1] === '0'
    )
      continue;
    const oldID = peaks.labels.indexOf(c.text),
      newID = peaks.labels.indexOf(alt);
    if (oldID < 0 || newID < 0) continue;
    const narrow = retile(c, gray, w, h, false),
      wide = retile(c, gray, w, h, true);
    if (!narrow || !wide) continue;
    const margin = ({ big }) => {
      const scores = peaks.scan(big);
      return scores[newID] - scores[oldID];
    };
    const gain = 0.5 * (margin(narrow) + margin(wide));
    if (gain < 2) continue;
    options.set(i, { alt, gain });
  }
  // Protect both slots if either one belongs to a longer established term.
  function covered(i, minLength) {
    for (let l = 0; l <= Math.min(5, i); l++) {
      const start = i - l;
      for (let n = Math.max(minLength, l + 1); n <= Math.min(6, chars.length - start); n++) {
        if (lex.words.has(chars.slice(start, start + n).join(''))) return true;
      }
    }
    return false;
  }
  const edits = new Map();
  function promote(i) {
    const c = cells[i],
      text = options.get(i).alt;
    edits.set(c, { ...c, text, candidates: [text, c.text, ...c.candidates.slice(2)] });
  }
  for (const [i, { alt, gain }] of options) {
    if (edits.has(cells[i])) continue;
    const next = options.get(i + 1);
    if (
      next &&
      lineIDs[i] === lineIDs[i + 1] &&
      gain + next.gain >= 9 &&
      lex.words.has(alt + next.alt) &&
      !covered(i, 3) &&
      !covered(i + 1, 3)
    ) {
      promote(i);
      promote(i + 1);
      continue;
    }
    // A lone replacement requires more image evidence. Do not dismantle
    // an existing dictionary word on a single contradictory image reading.
    if (gain < (revise.counts.has(alt) ? 3 : 7)) continue;
    if (!covered(i, 2)) promote(i);
  }
  if (!edits.size) return page;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => edits.get(c) ?? c);
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
