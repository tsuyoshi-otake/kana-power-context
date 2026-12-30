import { normalize, photoMask } from './image.js?v=2';

// Send only rasterized pixels to the worker; the text and font controls
// are demo inputs, never hints for the recognizer.
export function printSample($, changed) {
  const fonts = [
    '"Noto Sans CJK JP","Yu Gothic","Hiragino Sans",Meiryo,sans-serif',
    '"Noto Serif CJK JP","Yu Mincho","Hiragino Mincho ProN",serif',
  ];
  const examples = [...'ニガエぺカ山書'];
  const sample = $('printCanvas');
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  const field = $('printText');
  const glyph = () => Array.from(field.value.normalize('NFC').trim())[0] || '';
  function draw() {
    const ch = glyph();
    const family = +$('printFace').value;
    const bold = $('printBold').checked;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, sample.width, sample.height);
    ctx.font = (bold ? '700 ' : '400 ') + '84px ' + fonts[family];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'black';
    ctx.fillText(ch, 72, 72);
    $('printEmpty').hidden = !!ch;
    sample.setAttribute('aria-label', '印字見本 ' + ch);
    for (const b of $('printLetters').children)
      b.setAttribute('aria-pressed', String(b.textContent === ch));
    if (!ch) return null;
    const { data } = ctx.getImageData(0, 0, sample.width, sample.height);
    return normalize(photoMask(data, 144, 144), 144, 144);
  }
  function select(c) {
    field.value = c;
    changed();
  }
  for (const c of examples) {
    const b = document.createElement('button');
    b.textContent = c;
    b.setAttribute('aria-label', '印字見本 ' + c);
    b.onclick = () => select(c);
    $('printLetters').append(b);
  }
  field.onfocus = () => field.select();
  field.oninput = (e) => {
    if (!e.isComposing) select(glyph());
  };
  field.oncompositionend = () => select(glyph());
  $('printFace').onchange = $('printBold').onchange = changed;
  function next() {
    select(examples[(examples.indexOf(glyph()) + 1) % examples.length]);
  }
  return { draw, next };
}
