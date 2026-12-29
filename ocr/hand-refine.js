import { mixedLine } from './hand-script.js';
import { stripEvidence, spanGuide } from './hand-strip.js';

const kata = (c) => /^[ァ-ヺー]$/u.test(c);
const latin = (c) => /^[0-9a-zA-Zπλσμ%=×+./±-]$/u.test(c);
const japanese = (c) => /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]$/u.test(c);
const end = (b) => b.x + b.width;
const top = (b) => b?.choices[0] ?? '';

// Treat a run as one decision. Context on both sides excludes the span itself.
// Both hypotheses stay frozen until every decision has been made.
function replace(first, next, a, b, i, j) {
  const before = first.slice(a, i),
    after = next.slice(b, j);
  if (before.map(top).join('') === after.map(top).join('')) return false;
  const jp = before.filter((q) => japanese(top(q)));
  if (!jp.length) return true;
  const left = top(first[a - 1]),
    right = top(first[i]);
  const kanaBody = jp.some((q) => kata(top(q)));
  if (kanaBody && (kata(left) || kata(right))) return false;
  if (jp.some((q) => q.confidence > 0.85 && top(q) === 'の')) return false;
  if (before.some((q) => latin(top(q)))) return true;
  if (kata(left) && kata(right)) return false;
  if (kanaBody && (kata(top(first[a - 2])) || kata(top(first[i + 1])))) return false;
  if ([left, right, top(next[b - 1]), top(next[j])].some(latin)) return true;
  return !(jp.some((q) => q.confidence > 0.85) || (before.length === 1 && after.length === 1));
}

// Join the two paths only at shared boundaries. Splits and merges preserve
// the source coordinates and never pair characters by their ordinal index.
export function reconcile(first, next) {
  const out = [];
  let a = 0,
    b = 0;
  while (a < first.length && b < next.length) {
    let i = a + 1,
      j = b + 1;
    while (end(first[i - 1]) !== end(next[j - 1])) {
      if (end(first[i - 1]) < end(next[j - 1])) {
        if (i >= first.length) return first;
        i++;
      } else {
        if (j >= next.length) return first;
        j++;
      }
    }
    out.push(...(replace(first, next, a, b, i, j) ? next.slice(b, j) : first.slice(a, i)));
    a = i;
    b = j;
  }
  return a === first.length && b === next.length ? out : first;
}

export function refineLine(line, cells, first) {
  const signal = stripEvidence(line, cells);
  if (!signal) return first;
  return reconcile(
    first,
    mixedLine(line, cells, (box) => spanGuide(signal, box)),
  );
}
