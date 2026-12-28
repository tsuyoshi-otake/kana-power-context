import { distance } from '../src/page_fixture.mjs';

export function clean(value) {
  return value.normalize('NFKC').replace(/\s/gu, '');
}

export function measure(reference, prediction) {
  const target = clean(reference.join('')),
    got = clean(prediction.join(''));
  return { characters: [...target].length, edits: distance(target, got) };
}

// The denominator is the total number of reference characters in the group.
// Do not average rounded page CERs or cap CER in the presence of insertions.
export function summarize(pages) {
  const groups = {};
  for (const kind of ['pen', 'print', 'all']) {
    const subset = pages.filter((p) => kind === 'all' || p.kind === kind);
    const group = { characters: 0, kana: 0, yomitoku: 0, yomitokuBoxes: 0 };
    for (const p of subset) {
      const a = measure(p.reference, p.kana),
        b = measure(p.reference, p.yomitoku);
      group.characters += a.characters;
      group.kana += a.edits;
      group.yomitoku += b.edits;
      group.yomitokuBoxes += measure(p.reference, p.yomitokuBoxes).edits;
    }
    groups[kind] = group;
  }
  return groups;
}
