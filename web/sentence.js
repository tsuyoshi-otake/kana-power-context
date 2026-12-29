// Only the confirmed text belongs to the draft. A stroke, crop, or late
// worker response must never write to it.
const key = 'kana-power-context:single:draft';
const graphemes = globalThis.Intl?.Segmenter
  ? new Intl.Segmenter('ja', { granularity: 'grapheme' })
  : null;

export function characters(value) {
  return graphemes
    ? Array.from(graphemes.segment(value), (part) => part.segment)
    : Array.from(value);
}

export function createSentence($, notify) {
  const field = $('sentence');
  let previous = '';
  function store() {
    try {
      if (field.value) sessionStorage.setItem(key, field.value);
      else sessionStorage.removeItem(key);
      $('storage').textContent = 'このタブ内に保持';
    } catch {
      // Storage can be unavailable, e.g. when website data is blocked.
      $('storage').textContent = '再読み込みで消えます';
    }
  }

  function refresh() {
    const empty = !field.value;
    $('count').textContent = characters(field.value).length + '文字';
    $('removeLast').disabled = $('copyAll').disabled = empty;
    $('clearAll').disabled = empty && !previous;
    $('clearAll').textContent = previous ? '元に戻す' : '全消去';
    $('useSentence').hidden = !trailingText();
    field.style.height = 'auto';
    field.style.height = field.scrollHeight + 'px';
  }

  function change(value, backup = '') {
    previous = backup;
    field.value = value;
    refresh();
    field.scrollTop = field.scrollHeight;
    store();
  }

  function trailingText() {
    return Array.from(field.value.split('\n').at(-1).normalize('NFC')).slice(-4).join('');
  }

  function append(text) {
    change(field.value + text);
  }

  $('removeLast').onclick = () => change(characters(field.value).slice(0, -1).join(''));
  $('clearAll').onclick = () => change(previous, field.value);
  $('newLine').onclick = () => append('\n');
  $('comma').onclick = () => append('、');
  $('period').onclick = () => append('。');
  $('copyAll').onclick = async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      notify('文章をコピーしました');
    } catch {
      field.focus();
      field.select();
      notify('全文を選択しました。コピー操作を行ってください。');
    }
  };
  field.oninput = (e) => {
    previous = '';
    refresh();
    if (!e.isComposing) store();
  };
  field.oncompositionend = store;
  function restore() {
    try {
      field.value = sessionStorage.getItem(key) || '';
    } catch {
      $('storage').textContent = '再読み込みで消えます';
    }
    previous = '';
    refresh();
    field.scrollTop = field.scrollHeight;
  }
  restore();
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) restore();
  });
  window.addEventListener('resize', refresh);
  return { append, trailingText };
}
