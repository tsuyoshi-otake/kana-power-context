import { normalize, photoMask } from './image.js?v=2';
import { printSample } from './print-sample.js';
import { handwriting } from './handwriting.js';
import { createSentence } from './sentence.js?v=1';
import { drawSample, samples } from './samples.js?v=2';
const $ = (s) => document.getElementById(s);
const pad = $('pad'),
  ctx = pad.getContext('2d', { willReadFrequently: true });
let inputMode = 'draw',
  sample = location.hash === '#rough' ? 'rough' : 'あ',
  strokes = [],
  active = null,
  photo = null,
  crop = null,
  rectStart = null;
let task = 0,
  imageId = 0,
  ready = false,
  pixels,
  debounce,
  worker,
  choices = [],
  picked = '',
  toast;
const hint = '前後それぞれ最大4文字を使って候補を並べ替えます。';
function notify(msg) {
  $('message').textContent = msg;
  $('message').hidden = false;
  clearTimeout(toast);
  toast = setTimeout(() => ($('message').hidden = true), 4000);
}
const sentence = createSentence($, notify);
const gallery = handwriting(
  $,
  () => {
    if (inputMode === 'ink') update();
  },
  notify,
);

const printGallery = printSample($, () => {
  if (inputMode === 'print') update();
});
function status(text, kind = 'ready') {
  $('status').className = 'status ' + kind;
  $('statusText').textContent = text;
  $('retry').hidden = kind !== 'bad';
}
function scriptName(ch) {
  if (/[ぁ-ゞ]/.test(ch)) return 'ひらがな';
  if (/[ァ-ヾ]/.test(ch)) return 'カタカナ';
  return '漢字';
}
function choose(i) {
  picked = choices[i] || '';
  $('glyph').textContent = picked;
  $('insert').textContent = picked || '?';
  $('waiting').hidden = !!picked;
  $('resultActions').hidden = !picked;
  $('quickAdd').textContent = picked ? '「' + picked + '」を追加' : '文字を追加';
  $('quickAdd').disabled = $('commit').disabled = $('copy').disabled = !picked;
  $('rankLabel').textContent = '第' + (i + 1) + '候補';
  $('unicode').textContent = picked
    ? 'U+' + picked.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')
    : '';
  $('script').textContent = scriptName(picked);
  for (const [j, b] of [...$('choices').children].entries())
    b.setAttribute('aria-pressed', String(j === i && !!picked));
}
function results(list = []) {
  choices = list;
  $('choices').replaceChildren(
    ...Array.from({ length: 5 }, (_, i) => {
      const b = document.createElement('button'),
        n = document.createElement('span');
      n.textContent = i + 1;
      b.append(n, list[i] || '–');
      b.disabled = !list[i];
      b.setAttribute('aria-label', '第' + (i + 1) + '候補 ' + (list[i] || ''));
      b.onclick = () => choose(i);
      return b;
    }),
  );
  choose(0);
  if (!list.length) {
    $('size').textContent = '';
    $('timing').textContent = '';
    $('method').textContent = '入力待ち';
    $('contextHint').textContent = hint;
  }
}
function invalidate() {
  ++task;
  clearTimeout(debounce);
  $('quickAdd').disabled = $('commit').disabled = $('copy').disabled = true;
  for (const b of $('choices').children) b.disabled = true;
}
function schedule(wait = 0) {
  invalidate();
  const id = task,
    left = $('left').value,
    right = $('right').value;
  $('resetContext').hidden = !(left || right);
  $('tryContext').hidden = !!(inputMode !== 'draw' || !sample || left || right);
  $('printNote').textContent = '';
  if (!pixels) {
    results();
    return;
  }
  if (!ready) return;
  debounce = setTimeout(() => {
    $('method').textContent = '認識中…';
    worker.postMessage({
      id, imageId, pixels, left, right,
      rough: inputMode !== 'print' && $('roughMode').checked,
      paper: !$('paperLabel').hidden && $('paperMode').checked,
    });
  }, wait);
}
function init() {
  clearTimeout(debounce);
  ++task;
  worker?.terminate();
  results();
  ready = false;
  status('モデル読込中', '');
  const fail = () => {
    ready = false;
    status('読込失敗', 'bad');
    notify('モデルを読み込めません。最新版のブラウザで再試行してください。');
  };
  try {
    const url = new URL('./demo-worker.js?v=1', import.meta.url);
    worker = new Worker(url, { type: 'module' });
  } catch {
    fail();
    return;
  }
  worker.onerror = fail;
  worker.onmessage = ({ data: d }) => {
    if (d.status === 'failed') {
      fail();
      return;
    }
    if (d.status === 'ready') {
      ready = true;
      status('準備完了');
      schedule();
      return;
    }
    if (d.id !== task) return;
    if (d.status === 'error') {
      results();
      notify('認識に失敗しました。もう一度お試しください。');
      return;
    }
    const context = d.context;
    const clean = (list) => list.filter((x) => x !== 'REJECT');
    results(clean(d.ranked));
    $('method').textContent = context
      ? '文脈で補正'
      : d.corrected
        ? '印字補正'
        : inputMode !== 'print' && $('roughMode').checked
          ? '走り書き補正'
          : !$('paperLabel').hidden && $('paperMode').checked
            ? '原稿補正'
            : '画像のみ';
    const mode = context ? 'given' : 'image';
    $('size').textContent = document.querySelector(
      '[data-mode="' + mode + '"] dd span',
    ).textContent;
    $('timing').textContent = d.ms + ' ms';
    const before = clean(d.plain)[0];
    if (inputMode === 'print') {
      $('printNote').textContent = context
        ? '文脈補正中は印字照合を使いません'
        : d.corrected && before
          ? '照合前「' + before + '」' + scriptName(before) + ' → 「' + choices[0] + '」' + scriptName(choices[0])
          : '書体や太さを変えて試せます';
    }
    $('contextHint').textContent = d.warning
      ? '文脈モデルを読み込めないため、画像のみの結果です。'
      : !context
        ? hint
        : '文脈補正前の第1候補は「' +
          before +
          '」。' +
          (before === choices[0]
            ? '文脈を加えても同じ結果です。'
            : '文脈を加えると「' + choices[0] + '」になります。');
  };
}
$('retry').onclick = init;
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(picked);
    notify('「' + picked + '」をコピーしました');
  } catch {
    const r = document.createRange();
    r.selectNodeContents($('glyph'));
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
    notify('文字を選択しました。コピー操作を行ってください。');
  }
};
for (const field of [$('left'), $('right')]) {
  field.oninput = (e) => {
    if (e.isComposing) invalidate();
    else schedule(160);
  };
  field.oncompositionend = () => schedule(160);
}
$('useSentence').onclick = () => {
  $('left').value = sentence.trailingText();
  $('right').value = '';
  schedule();
};
$('resetContext').onclick = () => {
  $('left').value = '';
  $('right').value = '';
  schedule();
};

function update() {
  imageId++;
  if (inputMode === 'print') {
    pixels = printGallery.draw();
  } else if (inputMode === 'ink') {
    pixels = gallery.pixels();
  } else if (inputMode === 'photo') {
    if (!photo) {
      pixels = null;
      schedule();
      return;
    }
    const { x, y, w, h } = crop || { x: 0, y: 0, w: photo.width, h: photo.height };
    const data = photo.getContext('2d').getImageData(x, y, w, h).data;
    const mask = photoMask(data, w, h, Number($('contrast').value), $('invert').checked);
    pixels = normalize(mask, w, h);
    $('photoTip').textContent = pixels
      ? '画像をドラッグして、読みたい1文字を囲めます。'
      : '文字が見つかりません。範囲や濃さ、白黒反転をお試しください。';
  } else {
    const w = pad.width,
      h = pad.height;
    const img = ctx.getImageData(0, 0, w, h).data;
    const ink = new Uint8Array(w * h);
    for (let i = 0; i < ink.length; i++) ink[i] = img[i * 4 + 3] > 66 ? 255 : 0;
    pixels = normalize(ink, w, h);
  }
  schedule(inputMode === 'ink' || (sample && inputMode === 'draw') ? 0 : 100);
}

function controls() {
  const photoMode = inputMode === 'photo';
  $('sampleBadge').hidden = $('startHint').hidden = !sample;
  $('emptyHint').hidden = !!sample || !!strokes.length;
  $('roughExample').hidden = $('undo').hidden = inputMode !== 'draw';
  $('sampleBadge').textContent = sample === 'rough' ? '走り書きの見本' : '見本';
  $('undo').disabled = !strokes.length;
  $('clear').disabled = photoMode ? !photo : !sample && !strokes.length;
  $('photoTools').hidden = !photoMode || !photo;
  $('drop').hidden = !!photo;
  $('preview').hidden = !photo;
  for (const b of $('samples').children)
    b.setAttribute('aria-pressed', String(b.textContent === sample));
}
function drawStroke(s) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#203431';
  ctx.lineWidth = s.width;
  ctx.beginPath();
  ctx.moveTo(...s.points[0]);
  for (const p of s.points.slice(1)) ctx.lineTo(...p);
  if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.01, s.points[0][1]);
  ctx.stroke();
}
function render() {
  if (inputMode !== 'draw') return;
  const { width, height } = pad.getBoundingClientRect();
  if (!width || !height) return;
  pad.width = Math.round((width * 640) / height);
  pad.height = 640;
  ctx.save();
  ctx.translate(pad.width / 2, 320);
  if (sample) {
    const side = Math.min(pad.width, 640) * 0.85;
    ctx.translate(-side / 2, -side / 2);
    drawSample(ctx, sample, side);
  } else {
    ctx.scale(2, 2);
    for (const s of strokes) drawStroke(s);
  }
  ctx.restore();
  controls();
}
function point(e) {
  const r = pad.getBoundingClientRect();
  return [
    ((e.clientX - r.left - r.width / 2) * 320) / r.height,
    ((e.clientY - r.top - r.height / 2) * 320) / r.height,
  ];
}
pad.onpointerdown = (e) => {
  if (active !== null || e.button !== 0) return;
  e.preventDefault();
  pad.setPointerCapture(e.pointerId);
  active = e.pointerId;
  invalidate();
  if (sample) {
    sample = '';
    $('tryContext').hidden = true;
    results();
  }
  strokes.push({ points: [point(e)], width: +$('width').value });
  render();
};
pad.onpointermove = (e) => {
  if (e.pointerId !== active) return;
  const pts = e.getCoalescedEvents?.() || [];
  for (const part of pts.length ? pts : [e]) strokes.at(-1).points.push(point(part));
  render();
};
pad.onpointerup =
  pad.onpointercancel =
  pad.onlostpointercapture =
    (e) => {
      if (e.pointerId !== active) return;
      if (e.type === 'pointerup') strokes.at(-1).points.push(point(e));
      active = null;
      render();
      update();
    };
function undo() {
  if (active === null && strokes.length) {
    strokes.pop();
    render();
    update();
  }
}
$('undo').onclick = undo;
document.addEventListener('keydown', (e) => {
  if (
    inputMode === 'draw' &&
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === 'z' &&
    !e.target.matches('input, textarea')
  ) {
    e.preventDefault();
    undo();
  }
});
// The mobile sentence editor sticks to the top. Bring the next drawing or
// crop below it after choosing a result further down the page.
function revealInput() {
  const editor = document.querySelector('.composer');
  if (getComputedStyle(editor).position !== 'sticky') return;
  const offset =
    document.querySelector('.panel.input').getBoundingClientRect().top -
    editor.getBoundingClientRect().bottom -
    10;
  if (offset < 0) window.scrollBy({ top: offset, behavior: 'instant' });
}
$('quickAdd').onclick = $('commit').onclick = () => {
  if ($('commit').disabled || !picked || active !== null || rectStart) return;
  sentence.append(picked);
  $('left').value = $('right').value = '';
  if (inputMode === 'print') {
    printGallery.next();
  } else if (inputMode === 'ink') {
    gallery.next();
  } else if (inputMode === 'photo') {
    // Keep the page in view for selecting the next character from the same photo.
    pixels = null;
    schedule();
    $('photoTip').textContent = '次に読みたい文字をドラッグして囲んでください。';
  } else {
    clearInput();
  }
  revealInput();
};
function clearInput() {
  if (inputMode === 'photo') {
    photo = null;
    crop = null;
    $('photoCanvas').width = 1;
    rectStart = null;
    $('photoTip').textContent = '白地に濃い文字の画像がおすすめです。印字は自動で照合します。';
  } else {
    sample = '';
    strokes = [];
    active = null;
    render();
  }
  controls();
  update();
}
$('clear').onclick = clearInput;
function showSample(name) {
  sample = name;
  strokes = [];
  active = null;
  render();
  update();
}
function contextExample() {
  $('left').value = '富士';
  $('right').value = 'に登る';
  showSample('山');
}
$('roughMode').checked = sample === 'rough';
$('paperMode').onchange = () => {
  if ($('paperMode').checked) $('roughMode').checked = false;
  schedule();
};
$('roughMode').onchange = () => {
  if ($('roughMode').checked) $('paperMode').checked = false;
  if (active === null) schedule();
};
$('roughExample').onclick = () => {
  $('paperMode').checked = false;
  $('roughMode').checked = true;
  showSample('rough');
};
$('tryContext').onclick = () => {
  if (inputMode !== 'draw' || !sample) return;
  contextExample();
  $('resetContext').focus({ preventScroll: true });
};
for (const name of Object.keys(samples)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.setAttribute('aria-label', '見本 ' + name);
  b.onclick = () => showSample(name);
  $('samples').append(b);
}

function mode(name) {
  inputMode = name;
  for (const key of ['draw', 'photo', 'ink', 'print'])
    $(key + 'Mode').setAttribute('aria-pressed', String(key === name));
  $('drawing').hidden = $('drawTools').hidden = name !== 'draw';
  $('photo').hidden = $('photoTip').hidden = name !== 'photo';
  $('inkBoard').hidden = $('inkTools').hidden = name !== 'ink';
  $('inputTools').hidden = name === 'ink' || name === 'print';
  $('penOptions').hidden = name === 'print';
  $('roughTip').hidden = name !== 'draw';
  $('paperLabel').hidden = name !== 'ink' && name !== 'photo';
  $('printBoard').hidden = $('printTools').hidden = $('printSettings').hidden = name !== 'print';
  if (name === 'ink') gallery.open();
  controls();
  render();
  showCrop();
  update();
}
$('drawMode').onclick = () => mode('draw');
$('inkMode').onclick = () => mode('ink');
$('photoMode').onclick = () => mode('photo');
$('printMode').onclick = () => mode('print');
const canvas = $('photoCanvas');
function showCrop(box = crop) {
  const frame = $('selection');
  frame.hidden = !box || !photo || inputMode !== 'photo';
  if (frame.hidden) return;
  const r = canvas.getBoundingClientRect(),
    p = $('preview').getBoundingClientRect();
  const sx = r.width / photo.width,
    sy = r.height / photo.height;
  Object.assign(frame.style, {
    left: r.left - p.left + box.x * sx + 'px',
    top: r.top - p.top + box.y * sy + 'px',
    width: box.w * sx + 'px',
    height: box.h * sy + 'px',
  });
}
function photoPoint(e) {
  const r = canvas.getBoundingClientRect();
  const coord = (v, size) => Math.round(Math.min(1, Math.max(0, v)) * size);
  return [
    coord((e.clientX - r.left) / r.width, photo.width),
    coord((e.clientY - r.top) / r.height, photo.height),
  ];
}
function region(e) {
  const [x, y] = photoPoint(e),
    [a, b] = rectStart;
  return { x: Math.min(a, x), y: Math.min(b, y), w: Math.abs(x - a), h: Math.abs(y - b) };
}
canvas.onpointerdown = (e) => {
  if (e.button !== 0 || !photo || !e.isPrimary) return;
  canvas.setPointerCapture(e.pointerId);
  rectStart = photoPoint(e);
};
canvas.onpointermove = (e) => {
  if (rectStart && e.isPrimary) showCrop(region(e));
};
canvas.onpointerup = (e) => {
  if (!rectStart || !e.isPrimary) return;
  const box = region(e);
  rectStart = null;
  if (box.w >= 5 && box.h >= 5) {
    crop = box;
    update();
  }
  showCrop();
};
canvas.onpointercancel = () => {
  rectStart = null;
  showCrop();
};
$('resetCrop').onclick = () => {
  crop = null;
  showCrop();
  update();
};
$('contrast').oninput = update;
$('invert').onchange = update;
async function openPhoto(file) {
  if (!file) return;
  if (!file.type.startsWith('image/') || file.type.includes('svg')) {
    notify('PNG・JPEGなどの画像を選んでください。');
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const scale = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
    canvas.width = Math.max(1, Math.round(im.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(im.naturalHeight * scale));
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.fillStyle = 'white';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.drawImage(im, 0, 0, canvas.width, canvas.height);
    photo = canvas;
    crop = null;
    rectStart = null;
    $('contrast').value = '0';
    $('invert').checked = false;
    mode('photo');
    revealInput();
  } catch {
    notify('画像を開けません。PNGまたはJPEGでお試しください。');
  } finally {
    URL.revokeObjectURL(url);
  }
}
$('selectFile').onclick = $('replace').onclick = () => $('file').click();
$('takePhoto').onclick = () => $('cameraFile').click();
for (const input of [$('file'), $('cameraFile')])
  input.onchange = () => {
    openPhoto(input.files[0]);
    input.value = '';
  };
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ + V' : 'Ctrl + V';
$('pasteKey').textContent = shortcut;
document.addEventListener('paste', (e) => {
  const f = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
  if (f) {
    e.preventDefault();
    openPhoto(f);
  }
});
$('paste').onclick = async () => {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) {
        await openPhoto(await item.getType(type));
        return;
      }
    }
    notify('クリップボードに画像がありません。');
  } catch {
    notify('画像をコピーして ' + shortcut + ' で貼り付けるか、画像を選択してください。');
  }
};
document.addEventListener('dragover', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  $('dropping').hidden = false;
});
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('dropping').hidden = true;
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  $('dropping').hidden = true;
  openPhoto(e.dataTransfer.files[0]);
});
new ResizeObserver(() => {
  if (inputMode === 'photo') showCrop();
  else if (inputMode === 'draw' && active === null) {
    render();
    update();
  }
}).observe($('surface'));

function seed(n) {
  const notes = {
    53: '「5」は1文字用主モデルで、出力層の先頭にある文字です。',
    43: '＋ から正と負の重みが得られます。',
    32: '空白は13乗以降、下位64ビットがすべて0です。',
    64: '@ は10個すべての重みが0になります。',
  };
  $('seedInfo').textContent =
    'ASCII ' + n + ' ⁄ ' + notes[n] + ' この比較は認識結果に影響しません。';
  for (const b of $('seeds').children)
    b.setAttribute('aria-pressed', String(+b.dataset.byte === n));
  $('values').replaceChildren();
  for (let i = 11; i <= 20; i++) {
    const x = BigInt.asIntN(64, BigInt(n) ** BigInt(i)),
      fraction = Number(x) / 2 ** 63;
    const row = document.createElement('div'),
      power = document.createElement('span'),
      track = document.createElement('i'),
      bar = document.createElement('b');
    power.textContent = i + '乗';
    bar.style.width = Math.abs(fraction) * 50 + '%';
    bar.style.left = 50 + Math.min(0, fraction) * 50 + '%';
    if (x < 0) bar.style.background = '#d66a4c';
    track.append(bar);
    row.append(power, track, x.toString());
    $('values').append(row);
  }
}
for (const b of $('seeds').children) b.onclick = () => seed(+b.dataset.byte);
$('how').onclick = () => {
  $('mechanism').open = true;
};
if (location.hash === '#mechanism') $('mechanism').open = true;
seed(53);
results();
if (location.hash === '#print') {
  mode('print');
} else if (location.hash === '#context') {
  contextExample();
} else {
  mode(
    /^#handwriting(-\d+)?$/.test(location.hash)
      ? 'ink'
      : location.hash === '#photo'
        ? 'photo'
        : 'draw',
  );
}
init();
