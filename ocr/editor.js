import { formEditor } from './form-editor.js';
// Candidate choices are anchored to original glyphs, not UTF-16 indices.
// Stop offering replacements if a free edit changes the number of cells.
const $ = (id) => document.getElementById(id);
export function editor(view, notify) {
  const area = $('output');
  let rows = [],
    cells = [],
    suggestions = [],
    selected,
    unedited = '',
    dirty = false;
  const form = formEditor(view, (value) => {
    area.value = value;
    dirty = area.value !== unedited;
    $('copy').disabled = $('save').disabled = !area.value.trim();
  });
  function update() {
    const text = area.value;
    const n = Array.from(text.replaceAll('\n', '')).length;
    $('counts').textContent = n ? text.split('\n').length + '行・' + n + '文字' : '';
    $('copy').disabled = $('save').disabled = !text.trim();
    dirty = text !== unedited;
  }
  function values() {
    const lines = area.value.split('\n').map((line) => Array.from(line));
    if (rows.length !== lines.length || rows.some((row, i) => row.length !== lines[i].length))
      return null;
    return lines;
  }
  function choose(box) {
    const lines = values();
    selected = lines && box ? box : null;
    view.select(selected);
    $('suggestionBar').hidden = !lines || !suggestions.length;
    const index = suggestions.indexOf(selected);
    $('nextSuggestion').textContent = index < 0 || suggestions.length === 1
      ? '候補を確認'
      : '次を確認 ' + (index + 1) + ' / ' + suggestions.length;
    const items = [];
    const before = selected ? lines[box.row][box.col] : '';
    if (selected) items.push(...new Set([...box.choices, box.plain]));
    $('position').textContent = selected ? box.row + 1 + '行目・' + (box.col + 1) + '文字目' : '';
    $('hint').textContent = selected
      ? index >= 0
        ? '1文字ずつ再判定した候補は「' + box.suggestion + '」です。選ぶと本文に反映します。'
        : '候補を選ぶと文字が入れ替わります。本文も直接編集できます。'
      : rows.length && !lines
        ? '文字数が変わったため、本文を直接編集してください。'
        : '原稿の文字を選ぶと、候補を確認できます。';
    const buttons = Array.from({ length: 5 }, (_, i) => {
      const b = document.createElement('button'),
        key = document.createElement('small');
      b.disabled = !items[i];
      if (index >= 0 && items[i] && items[i] === selected.suggestion) b.classList.add('suggested');
      key.textContent = i + 1;
      b.append(key, items[i] ?? '–');
      b.setAttribute('aria-label', '第' + (i + 1) + '候補 ' + (items[i] ?? ''));
      b.setAttribute('aria-pressed', String(!!before && before === items[i]));
      b.onclick = () => {
        const next = values();
        if (!next || !selected) return;
        next[box.row][box.col] = items[i];
        area.value = next.map((line) => line.join('')).join('\n');
        update();
        pick(box);
      };
      return b;
    });
    $('choices').replaceChildren(...buttons);
  }
  function pick(box) {
    if (form.active()) return form.pick(box);
    if (!cells.includes(box)) return;
    choose(box);
    if (!selected) return;
    const strings = area.value.split('\n');
    const offset = strings.slice(0, box.row).reduce((s, v) => s + v.length + 1, 0);
    const line = Array.from(strings[box.row]);
    const at = offset + line.slice(0, box.col).join('').length;
    area.focus({ preventScroll: true });
    area.setSelectionRange(at, at + line[box.col].length);
    const ratio = box.row / Math.max(rows.length - 1, 1);
    area.scrollTop = (area.scrollHeight - area.clientHeight) * ratio;
  }
  $('nextSuggestion').onclick = () => {
    if (!suggestions.length) return;
    pick(suggestions[(suggestions.indexOf(selected) + 1) % suggestions.length]);
  };
  function atCaret() {
    if (!rows.length) return;
    const before = area.value.slice(0, area.selectionStart).split('\n');
    const line = rows[before.length - 1];
    if (line) choose(line[Math.min(Array.from(before.at(-1)).length, line.length - 1)]);
  }
  area.onclick = area.onkeyup = area.onselect = atCaret;
  area.oninput = () => {
    update();
    choose(null);
  };
  function render(lines, useContext) {
    return lines
      .map((row) => row.map((c) => (useContext ? c.choices[0] : c.plain)).join(''))
      .join('\n');
  }
  function set(lines, toggle = true) {
    form.display([]);
    rows = lines;
    cells = lines.flat();
    const useContext = !toggle || $('context').checked;
    suggestions = useContext ? cells.filter((c) => c.suggestion) : [];
    $('suggestionCount').textContent = suggestions.length + '字に別の読み候補があります';
    lines.forEach((row, i) =>
      row.forEach((c, j) => {
        c.row = i;
        c.col = j;
      }),
    );
    $('context').parentElement.hidden = !toggle;
    area.value = unedited = render(lines, useContext);
    area.readOnly = !lines.length;
    area.scrollTop = 0;
    $('context').disabled = !lines.length || !toggle;
    view.setBoxes(cells);
    update();
    choose(cells[0]);
  }
  const canReplace = () => !dirty || confirm('編集したテキストを置き換えますか？');
  $('context').onchange = () => {
    if (canReplace()) set(rows);
    else $('context').checked = !$('context').checked;
  };
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(area.value);
      notify('全文をコピーしました。');
    } catch {
      if (form.active()) notify('コピーできませんでした。TXTまたはCSV保存をお使いください。');
      else {
        area.select();
        notify('テキストを選択しました。コピー操作を行ってください。');
      }
    }
  };
  function download(value, type) {
    const a = document.createElement('a');
    const url = URL.createObjectURL(
      new Blob([value], { type: (type === 'csv' ? 'text/csv' : 'text/plain') + ';charset=utf-8' }),
    );
    a.href = url;
    a.download = 'kana-ocr.' + type;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  $('save').onclick = () => download(area.value, 'txt');
  $('csv').onclick = () => download('\ufeff' + form.csv(), 'csv');
  return {
    canReplace,
    set,
    forms(blocks) {
      form.display(blocks);
      unedited = area.value;
      dirty = false;
    },
    pick,
  };
}
