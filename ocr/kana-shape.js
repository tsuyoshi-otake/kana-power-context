// Normalizing every glyph to a square loses its size and baseline. Use the
// original boxes and neighbouring kana to recover small syllables and bars.
const full = 'やゆよつヤユヨツ';
const small = 'ゃゅょっャュョッ';
const katakana = /^[ァ-ヺ]$/u;
const palatal = /^[きぎしじちぢにひびぴみりキギシジチヂニヒビピミリ]$/u;

export function kanaChoices(boxes, choices, plain, printed = false) {
  if (boxes.length < 2) return choices;
  const heights = boxes
    .filter((b) => !b.mark && b.height > b.width * 0.25)
    .map((b) => b.height)
    .sort((a, b) => a - b);
  if (!heights.length) return choices;
  const height = heights[Math.floor(0.7 * heights.length)];
  const first = choices.map((c) => c[0]);
  const hasKana = (i) => katakana.test(plain[i]) || katakana.test(first[i]);
  const bars = boxes.map((b, i) => {
    if (
      !i ||
      b.mark ||
      b.width < height * 0.55 ||
      b.width < b.height * 4 ||
      b.height > height * 0.24
    )
      return false;
    const left = boxes[i - 1];
    const center = (b.y + b.height / 2 - left.y) / left.height;
    // A katakana loanword can end in a long vowel immediately before
    // a hiragana particle or suffix. Require a run and a centred bar.
    const previousBar =
      i >= 3 &&
      hasKana(i - 3) &&
      boxes[i - 2].width >= height * 0.55 &&
      boxes[i - 2].width >= boxes[i - 2].height * 4;
    const ending =
      printed && i >= 2 && (hasKana(i - 2) || previousBar) && /^[ぁ-ゖ。、]$/u.test(first[i + 1]);
    return (
      center > 0.2 &&
      center < 0.85 &&
      hasKana(i - 1) &&
      (i === boxes.length - 1 || hasKana(i + 1) || ending)
    );
  });
  return choices.map((list, i) => {
    const b = boxes[i];
    const promote = (ch) => [ch, ...list.filter((c) => c !== ch)].slice(0, 5);
    if (bars[i]) return promote('ー');
    // A neighbouring long vowel mark supports a visually leading katakana
    // over a kanji substituted by the language model.
    if ((bars[i + 1] || bars[i - 1]) && katakana.test(plain[i]) && !katakana.test(first[i]))
      return promote(plain[i]);
    const index = full.indexOf(first[i]);
    if (
      !i ||
      index < 0 ||
      b.mark ||
      b.height > height * (printed ? 0.83 : 0.75) ||
      b.width > height * 0.78
    )
      return list;
    const prev = boxes[i - 1];
    if (
      b.y - prev.y < height * (printed ? 0.15 : 0.18) ||
      b.y + b.height < prev.y + prev.height * 0.7
    )
      return list;
    if (index % 4 === 3) {
      if (i === boxes.length - 1 || !/^[ぁ-ゖァ-ヺ]$/u.test(first[i + 1])) return list;
    } else if (!palatal.test(first[i - 1])) return list;
    return promote(small[index]);
  });
}
