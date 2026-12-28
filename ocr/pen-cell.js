import { cellLine } from './layout.js?v=4';
import { readLatin } from './latin.js';

function strip(ink, w, l, r, top, bottom) {
  let y = bottom,
    bot = top,
    n = 0;
  for (let j = top; j < bottom; j++)
    for (let x = l; x < r; x++)
      if (ink[j * w + x]) {
        y = Math.min(y, j);
        bot = j + 1;
        n++;
      }
  return { x: l, end: r, y, bot, n };
}
function columns(ink, w, b) {
  const runs = [];
  for (let x = b.x; x < b.x + b.width; x++) {
    const a = strip(ink, w, x, x + 1, b.y, b.y + b.height);
    if (!a.n) continue;
    if (runs.at(-1)?.end === x) {
      const r = runs.at(-1);
      r.end++;
      r.y = Math.min(r.y, a.y);
      r.bot = Math.max(r.bot, a.bot);
      r.n += a.n;
    } else runs.push(a);
  }
  return runs;
}

// When two glyphs touch in the projection, prefer a cut that crosses
// few actual pen strokes. Small trailing kana need less horizontal space.
function split(ink, w, a) {
  let best = Infinity,
    cut;
  const W = a.end - a.x;
  for (let x = a.x + Math.ceil(0.31 * W); x < a.x + 0.68 * W; x++) {
    let cost = Math.abs(x - a.x - 0.55 * W) / W;
    for (let y = a.y; y < a.bot; y++) if (ink[y * w + x]) cost += ink[y * w + x - 1] ? 1 : 0.24;
    if (cost < best) {
      best = cost;
      cut = x;
    }
  }
  return [strip(ink, w, a.x, cut, a.y, a.bot), strip(ink, w, cut, a.end, a.y, a.bot)];
}
function glyphs(ink, w, runs, b, kana) {
  const H = b.height,
    list = [];
  const spans = runs.flatMap((a) => (a.end - a.x > (kana ? 0.81 : 1) * H ? split(ink, w, a) : a));
  for (let i = 0; i < spans.length; i++) {
    const a = spans[i],
      p = list.at(-1),
      q = spans[i + 1];
    // Crop detached marks separately, then compose the voiced kana in Unicode.
    if (kana && p && a.y - b.y <= H * 0.27) {
      if (a.bot - b.y <= H * 0.42 && a.bot - a.y <= H * 0.32 && a.x - p.end <= 0.4 * H) {
        p.acc = a.n > H * 0.7 ? '\u309a' : '\u3099';
        continue;
      }
      const top = strip(ink, w, a.x, a.end, a.y, b.y + Math.round(0.23 * H));
      const low = strip(ink, w, a.x, a.end, b.y + Math.round(0.23 * H), a.bot);
      if (
        top.n &&
        top.bot - b.y <= H * 0.32 &&
        (!low.n || low.y - top.bot > H * 0.24 || (p.acc && low.y > top.bot)) &&
        a.x - p.end <= 0.46 * H
      ) {
        p.acc = top.n > H * 0.7 ? '\u309a' : '\u3099';
        if (!low.n) continue;
        Object.assign(a, low);
      }
    }
    if (q && kana && a.end - a.x <= 0.21 * H && q.y - b.y <= 0.26 * H && q.bot - q.y > 0.5 * H) {
      const t = strip(ink, w, q.x, q.end, q.y, b.y + Math.ceil(0.29 * H)),
        z = strip(ink, w, q.x, q.end, b.y + Math.ceil(0.29 * H), q.bot);
      if (t.n && z.n && z.y - t.bot > H * 0.1) {
        a.acc = '\u3099';
        Object.assign(q, z);
      }
    }
    if (
      q &&
      a.end - a.x < (kana ? 0.215 : 0.32) * H &&
      q.x - a.end <= 0.22 * H &&
      q.end - a.x < 0.78 * H &&
      q.bot - q.y > 0.35 * H &&
      (kana || a.bot - a.y > H * 0.54)
    ) {
      list.push({ ...a, end: q.end, bot: Math.max(a.bot, q.bot), y: Math.min(a.y, q.y) });
      i++;
      continue;
    }
    if (kana && q && q.x === a.end && q.end - q.x > H * 0.32) {
      // A voiced glyph can overlap the following horizontal vowel mark.
      const base = strip(ink, w, a.x, a.x + Math.floor(0.7 * (a.end - a.x)), a.y, a.bot);
      if (base.n && base.y - a.y > H * 0.15) {
        a.y = base.y;
        a.acc = '\u3099';
      }
    }
    list.push({ ...a });
  }
  return list;
}

const small = 'ァィゥェォャュョッ',
  large = 'アイウエオヤユヨツ';
function readNarrow(ink, w, b, runs, readLine, kana = true) {
  const gs = glyphs(ink, w, runs, b, kana);
  if (!gs.length || gs.length > 120) return '';
  const scale = kana ? 1.3 : 1;
  const width = Math.ceil(b.width * scale);
  const page = {
    w: width,
    h: b.height,
    ink: new Uint8Array(width * b.height),
    offsets: new Int32Array(width),
    count: gs.length,
    cellScores: true,
  };
  for (let j = 0; j < b.height; j++)
    for (let i = 0; i < width; i++)
      page.ink[j * width + i] = ink[(b.y + j) * w + b.x + Math.floor(i / scale)];
  const line = gs.map(({ x, end, y, bot }) => ({
    x: Math.ceil(scale * (x - b.x)),
    y: y - b.y,
    width: Math.ceil(scale * (end - b.x)) - Math.ceil(scale * (x - b.x)),
    height: bot - y,
    ...(end - x >= 2 * (bot - y) && bot - b.y > b.height * 0.42 && y - b.y < b.height * 0.68
      ? { mark: 'ー' }
      : {}),
  }));
  page.lines = [line];
  const letters = readLine(page, line);
  // Preserve strongly supported visual candidates in a mixed address,
  // where unusual word sequences can skew the general language model.
  if (!kana)
    return letters
      .map((c) => {
        const [a, z] = c.scores || [];
        return z && a.score - z.score > 2 ? a.ch : c.choices[0];
      })
      .join('');
  // Do not bias a whole line toward katakana on the strength of an
  // isolated glyph. Sparse hiragana can have the same stroke density.
  const anchors = letters.filter(
    (c, i) => line[i].mark || c.scores?.slice(0, 6).some((v) => /^[ァ-ヴ]$/.test(v.ch)),
  );
  if (anchors.length < letters.length * 0.4) return letters.map((c) => c.choices[0]).join('');
  let text = '';
  for (const [i, v] of letters.entries()) {
    const { mark, y, height } = line[i],
      { acc } = gs[i];
    const candidates = v.scores?.map((e) => e.ch).filter((ch) => /^[ァ-ヴ]$/.test(ch)) || [];
    let ch = mark || candidates[0] || v.choices[0];
    if (ch === 'シ' && candidates.includes('ン') && i && height < b.height * 0.62) ch = 'ン';
    if (acc) {
      const voiced = (ch + acc).normalize('NFC');
      if (voiced.length === 1) ch = voiced;
    }
    if (i && y >= b.height * 0.29 && height <= b.height * 0.59) {
      // Small vowels following フ and ヴ can occupy just a few pixels.
      if (/[フヴ]$/.test(text) && !large.includes(ch) && !small.includes(ch))
        ch = candidates.find((c) => 'アイウエオ'.includes(c)) || 'ア';
      if (large.includes(ch)) ch = small[large.indexOf(ch)];
    }
    text += ch;
  }
  return text;
}

// Use a small vocabulary of common business suffixes only in fields which
// name organisations or securities. A suffix must already be a plausible
// visual reading at every position, close to the unconstrained decoder.
// Never insert missing glyphs, replace numbers or infer a specific issuer.
const businessEndings = (
  '株式会社 合同会社 有限会社 信用金庫 信用組合 投資法人 投資信託 ' +
  '銀行 証券 保険 金融 信託 商事 商社 通信 電力 電子 電機 工業 産業 化学 製薬 ' +
  '鉄道 交通 自動車 運輸 建設 物産 不動産 食品 出版 製作所 研究所'
).split(' ');
export function businessReading(letters, heading) {
  const raw = letters.map((c) => c.choices[0]).join('');
  if (!/銘柄名|会社名|取引先|機関名|銀行名|発注先|支払先|御中/.test(heading)) return raw;
  let result = raw,
    best = 0;
  for (const suffix of businessEndings) {
    if (suffix.length > letters.length) continue;
    let gain = 0;
    for (const [i, ch] of [...suffix].entries()) {
      const current = letters[letters.length - suffix.length + i];
      const candidates = current.scores;
      const choice = candidates?.find((c) => c.ch === ch);
      const base = candidates?.find((c) => c.ch === current.choices[0]);
      if (
        !choice ||
        !base ||
        candidates[0].score - choice.score > 3.5 ||
        base.score - choice.score > 1
      ) {
        gain = -Infinity;
        break;
      }
      gain += choice.score - base.score + 0.55;
    }
    if (gain > best) {
      result = raw.slice(0, -suffix.length) + suffix;
      best = gain;
    }
  }
  return result;
}

function standard(ink, w, box, readLine, heading) {
  const page = cellLine(ink, w, box);
  if (!page.count || page.count > 120) return '';
  page.cellScores = !!heading;
  return businessReading(readLine(page, page.lines[0]), heading);
}
export function readPenCell(ink, w, h, box, readLine, heading = '') {
  if (box.width < 2 || box.height < 3) return '';
  const runs = columns(ink, w, box);
  if (!runs.length || runs.length > 360) return '';
  // Use narrower grouping only for sparse handwriting or explicit kana fields.
  const fill = runs.reduce((n, r) => n + r.n, 0) / box.width;
  const H = box.height;
  // Require both a geometric dash and a confident numeric start.
  const dash = runs.findIndex(
    (r, i) =>
      i >= 3 &&
      r.bot - r.y < H * 0.18 &&
      r.end - r.x > 2 * (r.bot - r.y) &&
      runs[i - 1].end - runs[i - 1].x < H * 0.4,
  );
  if (dash > 2 && fill >= 4.1) {
    const x = runs[dash - 1].x;
    const suffix = readLatin(ink, w, h, { ...box, x, width: box.x + box.width - x }, 'mixed');
    if (suffix.confidence > 0.65 && /^\d+-\d/.test(suffix.text))
      return readNarrow(ink, w, box, runs.slice(0, dash - 1), readLine, false) + suffix.text;
  }
  const condensed = fill < 4.1 || (fill < H * 0.16 && box.width / runs.length < H * 0.64);
  if (runs.length >= 3 && (condensed || /フリガナ|カナ/.test(heading))) {
    // A dense kanji suffix still benefits from the full-width segmenter.
    const dense = Math.max(5, H * 0.22);
    const k = runs.findIndex(
      (a, i) =>
        i > 2 &&
        a.n / (a.end - a.x) > dense &&
        a.bot - a.y > H * 0.82 &&
        runs.slice(i).every((r) => r.n / (r.end - r.x) > dense),
    );
    if (k > 2 && k < runs.length - 1) {
      return (
        readNarrow(ink, w, box, runs.slice(0, k), readLine) +
        standard(
          ink,
          w,
          { ...box, x: runs[k].x, width: box.x + box.width - runs[k].x },
          readLine,
          heading,
        )
      );
    }
    return readNarrow(ink, w, box, runs, readLine);
  }
  return standard(ink, w, box, readLine, heading);
}
