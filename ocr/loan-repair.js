import { maskOf } from './hand-lines-ink.js';
const narrow = (ch) => /^[ァィゥェォャュョッー]$/.test(ch);
const median = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];

// Treat a broken katakana run as a possible missed or fragmented glyph.
// Generate only words already in the shared lexicon. Compare the local
// character model on both sides of the proposal before touching the boxes.
function propose(chars, j, src, lex, revise, gaps) {
  const letters = (seq) =>
    seq
      .map((c) => c.text)
      .join('')
      .normalize('NFKC')
      .replace(/[0-9]/g, '0');
  const left = letters(chars.slice(Math.max(0, j - 5), j));
  const right = letters(chars.slice(j + src.length, j + src.length + 5));
  function contextual(word) {
    let s = 0,
      p = left;
    for (const c of word + right) {
      s += revise.value(p, c, { discount: 0.78 });
      p = (p + c).slice(-5);
    }
    return s;
  }
  const old = contextual(src),
    rank = lex.words.get(src) || 0,
    seen = revise.counts.get(src) || 0;
  let best;
  for (let t = 0; t <= src.length; t++) {
    const stem = src.slice(0, t),
      tail = src.slice(t);
    const index = j + t,
      prefix = chars.slice(Math.max(0, index - 4), index);
    if (t && !lex.starts.has(stem) && !lex.words.has(stem)) break;
    let gap, whole;
    function local(c, drop) {
      if (drop) whole ??= gaps([...prefix, ...chars.slice(index, index + 5)])[prefix.length];
      else gap ??= gaps([...prefix, null, ...chars.slice(index, index + 4)])[prefix.length];
      const q = (drop ? whole : gap)(c);
      return q ? q[0] - 0.7 * q[1] : 0;
    }
    function replace(c) {
      if (!tail || rank || seen || src.length < 4 || tail[0] === c) return;
      const word = stem + c + tail.slice(1);
      const next = lex.words.get(word);
      if (next === undefined) return;
      const q = chars[index];
      const supported = q.candidates.includes(c);
      if (q.confidence > 0.94 && !supported) return;
      const count = revise.counts.get(word) || 0;
      const evidence = contextual(word) - old + 0.9 * Math.log(1 + count) + 0.8 * next;
      // A long word can supply a weakly recognized character. For short
      // runs demand stronger local support to avoid overwriting names.
      const score =
        src.length >= 6
          ? 0.26 * evidence + 0.85 * (src.length - 6) + (supported ? 2 : 0) - q.confidence
          : evidence - 7 * q.confidence - 8;
      if (score > 0 && (!best || score > best.score)) best = { t, c, replace: true, score };
    }
    function check(c, drop) {
      const word = stem + c + tail.slice(drop ? 1 : 0);
      const next = lex.words.get(word);
      if (next === undefined || word.length < 3) return;
      const count = revise.counts.get(word) || 0;
      const boost = contextual(word) - old;
      const edge = t === 0 || t === src.length - (drop ? 1 : 0);
      let score = boost + 0.9 * Math.log((1 + count) / (1 + seen)) + 0.8 * (next - rank);
      if (drop) {
        if (
          src.length < 4 ||
          (src.length === 4 && t === 3 && !narrow(tail[0])) ||
          seen > 1 ||
          rank > 2 ||
          (!edge && chars[index].confidence > 0.9)
        )
          return;
        score += 0.85 * (src.length - 5) + (edge ? 1.5 : 0) - 8;
        if (score < -4) return;
        score -= 0.4 * local(tail[0], true);
      } else {
        if (
          src.length === 2 &&
          !/^[ァィゥェォャュョー]$/.test(c) &&
          !/^[ァィゥェォャュョッー]/.test(src)
        )
          return;
        if (src.length === 2 && !count) return;
        if (edge && !count && src.length < 4) return;
        if (boost < 2 || seen > count + 1) return;
        score += 0.8 * (src.length - 4) + (edge ? -2 : 1) + (narrow(c) ? 2 : 0) - 11;
        if (score < -4) return;
        const hint = local(c, false);
        if (!narrow(c) && hint < 0.8) return;
        score += 0.4 * hint;
      }
      if (score > 0 && (!best || score > best.score)) best = { t, c, drop, score };
    }
    if (t < src.length) check('', true);
    for (let i = 0x30a1; i <= 0x30f7; i++) {
      const c = i === 0x30f7 ? 'ー' : String.fromCharCode(i);
      check(c, false);
      replace(c);
    }
  }
  return best;
}

// Inspect a narrow window that includes the inter-box gap and both
// potentially merged edges. Reject proposals in whitespace, and preserve
// the original boxes of unrelated characters.
export function recoverLoans(page, rgba, w, h, lex, revise, gaps) {
  if (!page.text || page.text.length > 1800 || !gaps || !/[ァ-ヺー]{2}/.test(page.text))
    return page;
  const v = page.vertical,
    [x, y, W, H] = v ? ['y', 'x', 'height', 'width'] : ['x', 'y', 'width', 'height'];
  const chars = page.lines.flatMap((l) => l.characters);
  let mask,
    added = 0,
    origin = 0;
  const lines = page.lines.map((line) => {
    const a = line.characters,
      offset = origin;
    origin += a.length;
    if (a.length < 4 || line.text.length !== a.length) return line;
    const s = median(a.map((c) => c.box[H]));
    if (s < 12) return line;
    let out;
    for (const m of [...line.text.matchAll(/[ァ-ヺー]{2,}/g)].reverse()) {
      const src = m[0],
        j = m.index;
      if (src.length > 14) continue;
      const pick = propose(chars, offset + j, src, lex, revise, gaps);
      if (!pick) continue;
      const { t, c, drop } = pick;
      const k = j + t;
      if (pick.replace) {
        const source = a[k];
        out ??= a.slice();
        out[k] = {
          ...source,
          text: c,
          confidence: Math.min(source.confidence, 0.45),
          candidates: [c, ...source.candidates.filter((z) => z !== c)].slice(0, 5),
        };
        added++;
        continue;
      }
      if (drop) {
        const a0 = a[k].box;
        let other;
        for (const idx of [k - 1, k + 1]) {
          if (idx < j || idx >= j + src.length) continue;
          const b = a[idx].box;
          const lo = Math.min(a0[x], b[x]),
            hi = Math.max(a0[x] + a0[W], b[x] + b[W]);
          if (!other || hi - lo < other.width) other = { lo, width: hi - lo, idx, b };
        }
        if (!other || other.width > 2.15 * s) continue;
        const { lo, width, idx, b } = other;
        const top = Math.min(a0[y], b[y]),
          bottom = Math.max(a0[y] + a0[H], b[y] + b[H]);
        if (bottom - top > 1.8 * s) continue;
        out ??= a.slice();
        out[idx] = {
          ...a[idx],
          confidence: Math.min(a[idx].confidence, 0.45),
          box: { [x]: lo, [y]: top, [W]: width, [H]: bottom - top },
        };
        out.splice(k, 1);
        added++;
        continue;
      }
      const l = a[k - 1]?.box,
        r = a[k]?.box;
      if (!l || !r) continue;
      const edge = t === 0 || t === src.length;
      const pitch = r[x] + r[W] * 0.5 - l[x] - l[W] * 0.5;
      if (pitch < 0.55 * s || pitch > 6.5 * s) continue;
      const gap = r[x] - l[x] - l[W];
      if (edge && gap < 0.25 * s && !narrow(c)) continue;
      if (src.length === 2 && pitch < 0.72 * s) continue;
      const first = Math.max(
        Math.ceil(l[x] + 1),
        Math.round(l[x] + l[W] - (t === 0 ? 0 : 0.4) * l[W]),
      );
      const last = Math.min(
        Math.floor(r[x] + r[W] - 1),
        Math.round(r[x] + (t === src.length ? 0 : 0.4) * r[W]),
      );
      if (last - first < 0.2 * s) continue;
      const center = median(
        a.slice(Math.max(0, k - 3), k + 3).map((q) => q.box[y] + 0.5 * q.box[H]),
      );
      let lo = last,
        hi = first,
        top = v ? w : h,
        bottom = 0,
        ink = 0;
      mask ??= maskOf(rgba, w, h);
      for (let u = first; u < last; u++) {
        for (
          let z = Math.max(0, Math.floor(center - 0.61 * s));
          z < Math.min(v ? w : h, center + 0.62 * s);
          z++
        ) {
          if (!mask[v ? u * w + z : z * w + u]) continue;
          ink++;
          lo = Math.min(lo, u);
          hi = Math.max(hi, u);
          top = Math.min(top, z);
          bottom = Math.max(bottom, z);
        }
      }
      if (ink < Math.max(4, 0.011 * s * s) || hi - lo + 1 < 0.12 * s) continue;
      const box = { [x]: lo, [y]: top, [W]: hi - lo + 1, [H]: bottom - top + 1 };
      out ??= a.slice();
      if (lo < l[x] + l[W]) out[k - 1] = { ...a[k - 1], box: { ...l, [W]: lo - l[x] } };
      if (hi >= r[x]) out[k] = { ...a[k], box: { ...r, [x]: hi + 1, [W]: r[x] + r[W] - hi - 1 } };
      out.splice(k, 0, { text: c, plain: c, candidates: [c], confidence: 0.35, box });
      added++;
    }
    return out ? { ...line, characters: out, text: out.map((c) => c.text).join('') } : line;
  });
  if (!added || added > Math.max(4, 0.07 * page.text.length)) return page;
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
