import { readPenCell } from './pen-cell.js';
import { createPrinted } from './printed.js';
import * as latin from './latin.js';

// Keep geometry in rectified pixels until the very last step. Split on
// whitespace between groups of words, never on the scale of a radical.
function strip(ink, w, b) {
  let l = b.x + b.width,
    r = b.x,
    t = b.y + b.height,
    d = b.y,
    n = 0;
  for (let y = b.y; y < b.y + b.height; y++)
    for (let x = b.x; x < b.x + b.width; x++)
      if (ink[y * w + x]) {
        l = Math.min(l, x);
        r = Math.max(r, x + 1);
        t = Math.min(t, y);
        d = Math.max(d, y + 1);
        n++;
      }
  if (n < 4 || d - t < 3 || r - l < 2) return null;
  return { x: l, y: t, width: r - l, height: d - t };
}

function intervals(values, gap, floor = 1) {
  const list = [];
  for (let i = 0; i < values.length; i++) {
    if (values[i] < floor) continue;
    if (list.length && i - list.at(-1)[1] <= gap) list.at(-1)[1] = i + 1;
    else list.push([i, i + 1]);
  }
  return list;
}

// A seal beside a company's contact details can bridge several printed
// lines. Use the unobstructed half to find baselines and flag the overlap.
function separateContact(ink, w, box, typical) {
  if (!typical || box.height < typical * 2.1 || box.width < box.height * 1.7) return [box];
  const counts = new Uint16Array(box.height),
    span = Math.floor(box.width * 0.5);
  for (let j = 0; j < box.height; j++)
    for (let i = 0; i < span; i++) if (ink[(j + box.y) * w + box.x + i]) counts[j]++;
  const lines = intervals(counts, 0, 2).filter(([t, b]) => b - t > typical * 0.45);
  if (lines.length < 2 || lines.some(([t, b]) => b - t > typical * 1.6)) return [box];
  const result = [];
  for (const [t, b] of lines) {
    let width = box.width;
    for (let x = span; x < box.width; x++) {
      let below = 0;
      for (let y = b; y < Math.min(b + typical, box.height); y++)
        if (ink[(y + box.y) * w + x + box.x]) below++;
      if (below > typical * 0.48 && box.height - b > typical) {
        width = x;
        break;
      }
    }
    const part = strip(ink, w, { x: box.x, y: box.y + t, width, height: b - t });
    if (part) result.push({ ...part, overlap: true });
  }
  return result.length > 1 ? result : [box];
}

function outside({ ink, w, h, tables }) {
  const rest = ink.slice();
  for (const table of tables)
    for (let y = table.y; y < table.y + table.height; y++)
      rest.fill(0, y * w + table.x, y * w + table.x + table.width);
  const mx = Math.floor(w * 0.016),
    my = Math.floor(h * 0.016),
    rows = new Uint32Array(h);
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) if (rest[y * w + x]) rows[y]++;
  let previous = 0;
  const result = [];
  for (const [t, b] of intervals(rows, 1, Math.max(3, Math.round(w / 215)))) {
    const height = b - t;
    if (height < 5 || height > h * 0.22) continue;
    const cols = new Uint32Array(w);
    for (let y = t; y < b; y++) for (let x = mx; x < w - mx; x++) if (rest[y * w + x]) cols[x]++;
    const words = [];
    for (const [l, r] of intervals(cols, Math.max(7, Math.round(height * 1.32)))) {
      if (r - l < height * 0.65) continue;
      const box = strip(rest, w, { x: l, y: t, width: r - l, height });
      if (box && box.height >= 5) words.push(box);
    }
    if (words.length) {
      const lines =
        words.length === 1 ? separateContact(rest, w, words[0], previous).map((a) => [a]) : [words];
      for (const row of lines) result.push({ y: row[0].y, rows: [row], kind: 'line' });
      previous = height;
    }
  }
  return result;
}
export function formRegions(grid) {
  const parts = [...outside(grid), ...grid.tables.map((t) => ({ ...t, kind: 'table' }))].sort(
    (a, b) => a.y - b.y,
  );
  if (parts.flatMap((p) => p.rows.flat()).length > 1200)
    throw new Error('表が大きすぎます。範囲を切り抜いてください。');
  return parts;
}

// A small preprinted heading can share a cell with much taller pen
// strokes. Split only at a gap and require a match in the printed atlas.
function caption(ink, w, h, box, print) {
  const H = box.height;
  if (box.width < 4 * H || H < 12) return;
  const counts = new Uint16Array(box.width);
  for (let y = box.y; y < box.y + H; y++)
    for (let j = 0; j < box.width; j++) if (ink[y * w + box.x + j]) counts[j]++;
  const bands = intervals(counts, Math.max(2, Math.floor(0.28 * H)));
  if (bands.length < 2) return;
  for (const leading of [true, false]) {
    const [l, r] = leading ? bands[0] : bands.at(-1);
    const small = strip(ink, w, { ...box, x: box.x + l, width: r - l });
    if (
      !small ||
      small.height > H * 0.68 ||
      small.width < 1.1 * small.height ||
      small.width > 8 * small.height
    )
      continue;
    const label = print(ink, w, h, small);
    if (
      !label.field ||
      (leading && !/^(フリガナ|ふりがな|カナ)$/.test(label.text)) ||
      (!leading && !/^(御中|様|殿)$/.test(label.text))
    )
      continue;
    const body = leading ? { ...box, x: box.x + r, width: box.width - r } : { ...box, width: l };
    const rest = strip(ink, w, body);
    if (rest) return { label: label.text, body: rest, leading };
  }
}

function fieldMode(name) {
  if (/コード|記号|型番/.test(name)) return 'code';
  if (/品番|商品番号|伝票番号|書番号/.test(name)) return 'mixed';
  if (/数量|個数|株数|金額|単価|価格|合計|小計|消費税|口座番号|電話番号|郵便番号/.test(name))
    return 'number';
  if (/名称|名$|内容|備考|品目|摘要|明細/.test(name)) return 'text';
  return '';
}

export function readForms(grid, parts, readLine, symbols, progress) {
  const print = createPrinted(readLine, symbols);
  const { ink, w, h } = grid;
  function field(rect, mode, heading = '') {
    const box = strip(ink, w, rect);
    if (!box) return { text: '', confidence: 1 };
    if (/^(お届出印|届出印|印鑑|押印)$/.test(heading)) return { text: '', manual: true, confidence: 0 };
    const args = [ink, w, h, box];
    if (mode && mode !== 'text') return latin.readLatin(...args, mode);
    const split = !mode && !rect.overlap && caption(ink, w, h, box, print);
    if (split) {
      const body = readPenCell(ink, w, h, split.body, readLine, split.label);
      return {
        text: split.leading ? split.label + ' ' + body : body + ' ' + split.label,
        confidence: 0.48,
      };
    }
    const hit = print(...args);
    if (rect.overlap) return { ...hit, confidence: 0.3 };
    if (hit.field) return hit;

    if (!mode && box.width > box.height * 2.3) {
      const date = latin.readDate(...args);
      if (date?.text) {
        if (date.prefixCount && date.box.x > box.x) {
          const label = print(ink, w, h, { ...box, width: date.box.x - box.x });
          if (label.field) return { ...date, text: label.text + ' ' + date.text };
        }
        return date;
      }
      if (hit.confidence >= 0.68) return hit;
      const n = latin.readNumberSuffix(...args);
      if (n?.text && n.confidence > 0.6 && /-/.test(n.text)) {
        const prefix = { ...box, width: n.box.x - box.x };
        const label = print(ink, w, h, prefix);
        return {
          ...n,
          text: (label.field ? label.text + ' ' : n.prefixCount === 1 ? '〒' : '') + n.text,
        };
      }
      const series = latin.readLatin(...args, 'mixed');
      if (series.confidence > 0.8 && /[0-9]{3}/.test(series.text)) return series;
    }
    if (hit.confidence >= 0.645) return hit;
    if (box.height < 13) return hit;
    return { text: readPenCell(ink, w, h, box, readLine, heading), confidence: 0.48 };
  }
  const blocks = [];
  for (const part of parts) {
    let headers = [];
    const rows = [];
    for (const row of part.rows) {
      const cells = [];
      for (const rect of row) {
        const title = headers.find(
          (c) => Math.abs(c.x - rect.x) < 4 && Math.abs(c.width - rect.width) < 5,
        );
        const mode =
          title?.mode || (row.length === 2 && cells[0]?.field ? fieldMode(cells[0].text) : '');
        const result = field(rect, mode, title?.field ? title.text : undefined);
        const text = result.text || '';
        const confidence = Number.isFinite(result.confidence) ? result.confidence : 0;
        cells.push({
          ...rect,
          text,
          confidence,
          manual: !!result.manual,
          field: !!result.field,
          box: grid.originalBox(rect),
        });
        progress();
      }
      if (
        part.kind === 'table' &&
        cells.length >= 2 &&
        cells.filter((c) => c.field || fieldMode(c.text)).length >= 2
      ) {
        headers = cells.map((c) => ({ ...c, mode: fieldMode(c.text) }));
      }
      if (cells.some((c) => c.text || c.manual)) rows.push(cells);
    }
    if (rows.length) blocks.push({ kind: part.kind, rows });
  }
  return blocks;
}
