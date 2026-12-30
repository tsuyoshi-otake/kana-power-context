import { createHandwritingReader } from '../sdk/hand/web/reader.mjs';
import { readLabels } from '../sdk/hand/labels.js';
import { readHandFile } from '../sdk/hand-files.js';
import { detectTables } from '../ocr/grid.js';
import { readForms, formRegions } from '../ocr/forms.js';
import { checkAmounts, exportText } from '../ocr/amounts.js';
import { segment } from '../ocr/layout.js?v=8';
import { checkFont } from '../ocr/font-check.js';
import { createReader } from '../ocr/reader.js?v=9';
import { routeLayout } from './route.js';
import { imagePixels, createCharacterReader, addSuggestions } from './review.js';

async function readRows(layout, read, labels, context, progress) {
  if (!layout.count) return { kind: 'text', text: '', vertical: false, lines: [] };
  if (layout.pitch && typeof OffscreenCanvas !== 'undefined') {
    try {
      checkFont(layout, labels);
    } catch {
      // The power-coded models also work when the device restricts font access.
    }
  }
  const recognize = await createReader(read);
  let n = 0;
  const step = () => progress(++n, layout.count);
  const lines = layout.lines.map((boxes) => {
    const characters = recognize(layout, boxes, step).map(
      ({ x, y, width, height, choices, plain }) => ({
        text: context ? choices[0] : plain,
        box: { x, y, width, height },
        candidates: choices,
        plain,
      }),
    );
    return { text: characters.map((ch) => ch.text).join(''), characters };
  });
  return { kind: 'text', text: lines.map((l) => l.text).join('\n'), vertical: false, lines };
}

async function readTable(grid, read, labels, progress) {
  const regions = formRegions(grid);
  const total = regions.reduce((n, r) => n + r.rows.flat().length, 0);
  let n = 0;
  const reader = await createReader(read);
  const parts = readForms(grid, regions, reader, labels, () => progress(++n, total));
  if (!parts.length) throw Error('表の中に文字が見つかりません。');
  return {
    kind: 'form', text: exportText(parts), csv: exportText(parts, true),
    checks: checkAmounts(parts), parts, blocks: parts,
  };
}

// Keep the hand reader's training scale, but return all rectangles in the
// common input frame. Scans up to 1600px pass through byte-for-byte.
function readHand(reader, image, progress) {
  const { data, width, height } = image;
  const scale = Math.min(1, 1600 / Math.max(width, height));
  if (scale === 1 || typeof OffscreenCanvas === 'undefined')
    return reader(data, width, height, progress);
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const source = new OffscreenCanvas(width, height);
  source.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  const ctx = new OffscreenCanvas(w, h).getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  const page = reader(ctx.getImageData(0, 0, w, h).data, w, h, progress);
  for (const line of page.lines) {
    for (const ch of line.characters) {
      const b = ch.box;
      if (!b) continue;
      const x = Math.round(b.x * width / w), y = Math.round(b.y * height / h);
      ch.box = {
        x, y,
        width: Math.round((b.x + b.width) * width / w) - x,
        height: Math.round((b.y + b.height) * height / h) - y,
      };
    }
  }
  return page;
}

export async function recognizePixels(image, options, load, progress = () => {}) {
  const { data, width, height } = image;
  const { mode = 'auto', context = true, review = true } = options;
  // Memoize by physical file, including reads made by the second look.
  const files = new Map();
  const get = (path) => {
    if (!files.has(path)) files.set(path, Promise.resolve(load(path)));
    return files.get(path);
  };
  const labels = await readLabels(get);
  if (labels.length !== 6541) throw Error('文字一覧を確認できません。');
  const read = async (path) => path === 'data/KanjiDNN_v4_classes.json'
    ? new TextEncoder().encode(JSON.stringify(labels)) : get(path);
  const open = () => createCharacterReader(read);
  const done = (engine, result) => ({ ...result, engine, width, height });
  if (mode === 'single') {
    const pixels = imagePixels(image, options.invert);
    if (!pixels) throw Error('画像に文字が見つかりません。');
    return done('single', await (await open())(pixels, options));
  }
  if (mode === 'auto' || mode === 'form') {
    const grid = detectTables(data, width, height);
    if (grid) return done('form', await readTable(grid, read, labels, progress));
    if (mode === 'form') throw Error('罫線で囲まれた表が見つかりません。');
  }
  let engine = mode, layout;
  if (mode === 'auto') {
    layout = segment(data, width, height, { threshold: options.threshold, deskew: options.deskew });
    engine = routeLayout(layout);
    if (options.rough || (options.spacing ?? 1) !== 1) layout = undefined;
  }
  let page;
  if (engine === 'hand') {
    layout = undefined;
    const reader = await createHandwritingReader((path) => readHandFile(path, get));
    page = readHand(reader, image, progress);
  } else if (engine === 'text') {
    layout ??= segment(data, width, height, options);
    page = await readRows(layout, read, labels, context, progress);
  } else {
    throw RangeError('読み取り方法が不正です。');
  }
  if (context && review) {
    try {
      await addSuggestions(page, image, open);
    } catch {
      // Optional models can fail to load offline. Keep the primary transcription.
      page.reviewFailed = true;
    }
  }
  return done(engine, page);
}
