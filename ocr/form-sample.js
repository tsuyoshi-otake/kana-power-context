// This fixture is drawn at runtime. Only its pixels go into recognition.
export function formSample() {
  const sheet = document.createElement('canvas');
  sheet.width = 1100;
  sheet.height = 770;
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.fillStyle = ctx.strokeStyle = '#152028';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 2.5;
  const font = 'Arial, "Noto Sans CJK JP", "Yu Gothic", Meiryo, sans-serif';
  ctx.textAlign = 'center';
  ctx.font = 'bold 42px ' + font;
  ctx.fillText('見積書', 550, 95);
  const xs = [70, 224, 560, 756, 884, 1030];
  const top = 185,
    step = 69;
  const rows = [
    ['品番', '品名', '単価', '数量', '金額'],
    ['3142', 'ノート', '¥240', '12', '¥2,880'],
    ['5824', 'ボールペン', '¥180', '8', '¥1,440'],
    ['6407', 'クリアファイル', '¥120', '4', '¥480'],
    ['小計', '¥4,800'],
    ['消費税', '¥480'],
    ['合計', '¥5,280'],
  ];
  for (const [r, row] of rows.entries()) {
    const edges = row.length === 2 ? [xs[2], xs[4], xs[5]] : xs;
    const y = top + r * step;
    for (const [c, value] of row.entries()) {
      const x = edges[c],
        w = edges[c + 1] - x;
      if (!r || (row.length === 2 && !c)) {
        ctx.fillStyle = '#eff5f4';
        ctx.fillRect(x, y, w, step);
      }
      ctx.strokeRect(x, y, w, step);
      ctx.fillStyle = '#152028';
      ctx.font = (!r ? 'bold ' : '') + '25px ' + font;
      ctx.textAlign = !r || !c ? 'center' : c === 1 && row.length > 2 ? 'left' : 'right';
      const pos =
        ctx.textAlign === 'center' ? x + w / 2 : ctx.textAlign === 'left' ? x + 17 : x + w - 17;
      ctx.fillText(value, pos, y + step / 2);
    }
  }
  return sheet;
}
