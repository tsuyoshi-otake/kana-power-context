import { normalize, photoMask } from './image.js?v=2';

// Original Omniglot filenames. The labels are only used by the answer button.
export const examples = [
  ['0520_19', 'む'],
  ['0488_12', 'あ'],
  ['0510_07', 'ぬ'],
  ['0502_02', 'そ'],
  ['0524_02', 'ゆ'],
  ['0531_20', 'わ'],
  ['0610_12', 'タ'],
  ['0602_03', 'キ'],
  ['0612_01', 'ツ'],
  ['0630_05', 'ヤ'],
  ['0622_07', 'フ'],
  ['0606_19', 'シ'],
];

export function original(id) {
  return new URL('./handwriting/' + id + '.png', import.meta.url).href;
}

export function handwriting($, changed, notify) {
  const board = $('inkLetter'),
    strip = $('inkStrip'),
    answer = $('inkAnswer');
  let index = -1,
    pixels = null;

  function reveal(show) {
    answer.setAttribute('aria-pressed', String(show));
    answer.textContent = show ? '正解は「' + examples[index][1] + '」' : '正解を見る';
  }

  function select(n) {
    index = (n + examples.length) % examples.length;
    const image = new Image(),
      url = original(examples[index][0]);
    $('inkNumber').textContent = '実筆 ' + (index + 1) + ' / ' + examples.length;
    $('inkOriginal').href = url;
    reveal(false);
    for (const [i, b] of [...strip.children].entries())
      b.setAttribute('aria-pressed', String(index === i));
    pixels = null;
    board.replaceChildren(image);
    changed();
    image.alt = '手書きのかな ' + (index + 1);
    image.onload = () => {
      // Ignore a slow response after the user has moved to another sample.
      if (image !== board.firstChild) return;
      const canvas = document.createElement('canvas');
      const w = (canvas.width = image.naturalWidth),
        h = (canvas.height = image.naturalHeight);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, w, h).data;
      pixels = normalize(photoMask(data, w, h, 0, false), w, h);
      changed();
    };
    image.onerror = () => {
      if (image === board.firstChild) notify('見本を読み込めません。もう一度選んでください。');
    };
    image.src = url;
  }

  const next = () => select(index + 1);
  $('inkPrev').onclick = () => select(index - 1);
  $('inkNext').onclick = next;
  answer.onclick = () => reveal(answer.getAttribute('aria-pressed') !== 'true');
  function open() {
    if (!strip.children.length) {
      for (const [i, [id]] of examples.entries()) {
        const b = document.createElement('button'),
          thumb = new Image();
        thumb.src = original(id);
        thumb.alt = '';
        b.setAttribute('aria-label', '実筆の見本 ' + (i + 1));
        b.onclick = () => select(i);
        b.append(thumb);
        strip.append(b);
      }
    }
    if (index < 0) {
      const number = Number(location.hash.match(/^#handwriting-(\d+)$/)?.[1]);
      select(number >= 1 && number <= examples.length ? number - 1 : 0);
    }
  }
  return { open, next, pixels: () => pixels };
}
