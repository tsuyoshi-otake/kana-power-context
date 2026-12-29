// Offsets use UTF-16, matching HTMLTextAreaElement.setSelectionRange.
// Keep the coordinates in the original raster even in zoomed/mobile views.
export function locateCharacters(lines) {
  let offset = 0;
  const boxes = [];
  for (const [row, line] of lines.entries()) {
    if (row) offset++;
    for (const [column, { box, text }] of line.characters.entries()) {
      boxes.push({ box, text, row, column, start: offset, end: offset + text.length });
      offset += text.length;
    }
  }
  return boxes;
}

export function hit(boxes, x, y) {
  let best,
    distance = Infinity;
  for (const item of boxes) {
    const { x: left, y: top, width, height } = item.box;
    const dx = x - left,
      dy = y - top;
    if (dx < 0 || dy < 0 || dx >= width || dy >= height) continue;
    const d = (dx / width - 0.5) ** 2 + (dy / height - 0.5) ** 2;
    if (d < distance) {
      best = item;
      distance = d;
    }
  }
  return best;
}

export function boxInspector(canvas, text, button, info) {
  const ctx = canvas.getContext('2d');
  let source,
    boxes = [],
    original = '',
    selected;
  const active = () => button.getAttribute('aria-pressed') === 'true';
  function draw(item) {
    selected = item;
    if (!source) return;
    ctx.putImageData(source, 0, 0);
    info.hidden = !active();
    if (!active()) return;
    ctx.save();
    const width = Math.max(1, canvas.width / Math.max(canvas.clientWidth, 1));
    const rect = ({ box: { x, y, width: w, height: h } }, focus) => {
      ctx.lineWidth = width * (focus ? 2 : 1);
      ctx.strokeStyle = focus ? '#a44500' : 'rgba(0,105,88,.68)';
      if (focus) {
        ctx.fillStyle = 'rgba(255,178,63,.3)';
        ctx.fillRect(x, y, w, h);
      }
      ctx.strokeRect(x, y, w, h);
    };
    for (const b of boxes) rect(b, false);
    if (item) rect(item, true);
    ctx.restore();
    info.textContent =
      text.value !== original
        ? '本文を編集したため、認識時の枠だけを表示しています。'
        : item
          ? item.row + 1 + '行目・' + (item.column + 1) + '文字目「' + item.text + '」'
          : '原稿の枠を押すと、読み取り結果の文字を選択できます。';
  }
  function clear() {
    if (source) ctx.putImageData(source, 0, 0);
    source = undefined;
    boxes = [];
    original = '';
    selected = undefined;
    info.hidden = true;
    info.textContent = '';
    button.disabled = true;
    button.setAttribute('aria-pressed', 'false');
  }
  button.addEventListener('click', () => {
    if (!boxes.length) return;
    if (!source) source = ctx.getImageData(0, 0, canvas.width, canvas.height);
    button.setAttribute('aria-pressed', String(!active()));
    draw();
  });
  canvas.addEventListener('click', (event) => {
    if (!active() || text.value !== original) return;
    const area = canvas.getBoundingClientRect();
    const b = hit(
      boxes,
      ((event.clientX - area.left) * canvas.width) / area.width,
      ((event.clientY - area.top) * canvas.height) / area.height,
    );
    draw(b);
    if (!b) return;
    text.focus({ preventScroll: true });
    text.setSelectionRange(b.start, b.end);
  });
  text.addEventListener('input', () => {
    if (active()) draw();
  });
  text.addEventListener('select', () => {
    if (!active() || text.value !== original) return;
    const b = boxes.find((p) => p.start === text.selectionStart && p.end === text.selectionEnd);
    if (b !== selected) draw(b);
  });
  new ResizeObserver(() => {
    if (active()) draw(selected);
  }).observe(canvas);
  return {
    clear,
    show(result) {
      clear();
      boxes = locateCharacters(result.lines);
      original = result.text;
      button.disabled = !boxes.length;
    },
  };
}
