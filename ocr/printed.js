import { cellLine } from './layout.js?v=4';
// Match printed glyphs to the local browser's Japanese font. The atlas is
// procedural and is never downloaded. All coordinates refer to the deskewed mask.
const N = 12;
const family = 'Arial, "Noto Sans CJK JP", "Yu Gothic", Meiryo, sans-serif';
const latin = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;+-/@%#&!?()¥';
const extras = '。、・「」（）：％';
const params = { threshold: 0.77 };
function bounds(ink, w, x, y, right, bottom) {
  let a = right,
    b = x,
    t = bottom,
    d = y,
    area = 0;
  for (let j = y; j < bottom; j++)
    for (let i = x; i < right; i++) {
      if (!ink[j * w + i]) continue;
      area++;
      a = Math.min(a, i);
      b = Math.max(b, i + 1);
      t = Math.min(t, j);
      d = Math.max(d, j + 1);
    }
  if (!area) return null;
  return { x: a, y: t, width: b - a, height: d - t, area };
}

// Area resampling reduces sensitivity to aliasing, blur and font weight.
function features(ink, w, box, nx = N) {
  const { x, y, width, height } = box;
  const data = new Float32Array(N * nx);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const v = ink[(y + j) * w + x + i];
      if (!v) continue;
      const l = (i * nx) / width,
        r = ((i + 1) * nx) / width,
        t = (j * N) / height,
        b = ((j + 1) * N) / height;
      for (let dy = Math.floor(t); dy < b; dy++)
        for (let dx = Math.floor(l); dx < r; dx++)
          data[dy * nx + dx] +=
            v * (Math.min(dx + 1, r) - Math.max(dx, l)) * (Math.min(dy + 1, b) - Math.max(dy, t));
    }
  // Normalize luminance and contrast.
  let mean = 0;
  for (const v of data) mean += v;
  let norm = 1;
  for (let i = 0; i < data.length; i++) {
    data[i] -= (mean / data.length) * 0.76;
    norm += data[i] ** 2;
  }
  for (let i = 0; i < data.length; i++) data[i] /= Math.sqrt(norm);
  return data;
}

// Financial and administrative field headings are often only 10 px high.
// Compare entire label images before splitting at uncertain character gaps.
// No values, form coordinates or sample-specific layout are stored.
const headings = [
  '振替 指示日 振替指示日 受付 依頼書 申込書 申請書 契約書 変更届 申告書 振込依頼書 送金依頼書 取引明細書 取引報告書 名義変更届 合計(税込) 合計(税抜) 税込金額 税抜金額',
  '年月日 日付 年度 月度 期間 開始日 終了日 期限 発行日 見積日 受注日 注文日 発注日 納品日 請求日 入金日 振込日 指定日 依頼日 ご依頼日 支払期日 有効期限',
  '見積書 御見積書 注文書 発注書 請書 納品書 請求書 領収書 受領書 検収書 明細書 請求明細書 見積明細書 仕入伝票 売上伝票',
  '宛先 御中 担当 担当者 会社名 部署名 取引先 得意先 発注元 発注先 送付先 支払先 納品先 納期 納入先 支払条件 備考 摘要 件名',
  '商品 商品名 品番 型番 品名 製品名 品目 名称 規格 区分 種別 内訳 詳細 内容 注文内容 明細 数量 数 単位 個数 数量単位 単価 金額 価格 原価 定価 売価 税額 税率 金額（税込） 金額（税抜）',
  '値引 値引き 送料 手数料 税抜 税込 非課税 消費税 消費税額 内消費税 小計 合計 総計 総額 合計（税込） 合計（税抜） 合計金額 税込合計 請求金額 お支払金額 御請求金額',
  '氏名 ご氏名 お名前 名前 住所 ご住所 所在地 性別 生年月日 フリガナ ふりがな 郵便番号 連絡先 電話 電話番号 携帯番号 法人番号 登録番号 西暦',
  '署名 印鑑 捺印 お届印 お届出印 本人確認 証券会社 銀行 支店 支店名 部支店名 金融機関名 口座管理機関名 口座名義 口座名義人 預金種別 口座種別 預金科目 振込先 振込金額 振替日 銘柄 銘柄名 株数 移管先 移管元',
];
for (const name of [
  '品目',
  '品',
  '商品',
  '顧客',
  '請求',
  '納品',
  '納品書',
  '注文',
  '発注',
  '見積',
  '請求書',
  '伝票',
  '管理',
  '銀行',
  '金融機関',
  '支店',
  '部支店',
  '口座',
  '証券',
  '機構加入者',
  '銘柄',
  '取引先',
  'お客様',
]) {
  headings.push(name + '番号', name + 'コード');
}
for (const action of ['振替', '振込', '移管', '送金', '変更', '開設']) {
  headings.push(action + '依頼書', '口座' + action + '依頼書', '口座' + action + '申込書');
}
for (const action of ['振替', '移管']) {
  for (const section of ['元口座', '先口座', '銘柄']) headings.push(action + section + 'の明細');
}
function labelAtlas() {
  if (typeof OffscreenCanvas === 'undefined') return [];
  const side = 32,
    c = new OffscreenCanvas(side * 13, 46),
    ctx = c.getContext('2d', { willReadFrequently: true });
  const labels = [];
  if (!ctx) return [];
  // If CJK glyphs all render as replacement boxes, use the model instead.
  ctx.font = side + 'px ' + family;
  const signature = (ch) => {
    ctx.clearRect(0, 0, side + 4, c.height);
    ctx.fillText(ch, 1, 34);
    return ctx.getImageData(0, 0, side + 4, c.height).data;
  };
  const a = signature('日'),
    b = signature('川');
  if (a.every((v, k) => v === b[k])) return [];

  const ink = new Uint8Array(c.width * c.height);
  for (const weight of ['400', '700']) {
    ctx.font = weight + ' ' + side + 'px ' + family;
    for (const text of new Set(headings.join(' ').split(' '))) {
      if (text.length < 2) continue;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillText(text, 3, 34);
      const raw = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let k = 0; k < ink.length; k++) ink[k] = raw[k * 4 + 3] >= 48 ? raw[k * 4 + 3] : 0;
      const b = bounds(ink, c.width, 0, 0, c.width, c.height);
      if (!b) continue;
      const size = Math.min(8, text.length) * 7;
      labels.push({ text, ratio: b.width / b.height, size, f: features(ink, c.width, b, size) });
    }
  }
  return labels;
}
function matchLabel(labels, ink, w, box) {
  let top = 0,
    next = 0,
    text = '';
  const samples = new Map();
  for (const label of labels) {
    const offset = Math.abs(Math.log(box.width / box.height / label.ratio));
    if (offset > 0.28) continue;
    if (!samples.has(label.size)) samples.set(label.size, features(ink, w, box, label.size));
    const data = samples.get(label.size);
    let score = -offset * offset * 2;
    for (let i = 0; i < data.length; i++) score += data[i] * label.f[i];
    if (score > top) {
      if (text !== label.text) next = top;
      top = score;
      text = label.text;
    } else if (text !== label.text) next = Math.max(next, score);
  }
  return { text, score: top, margin: top - next };
}

// A narrow column often wraps its caption after two or three glyphs. Try
// joining two rows with a common baseline only for whole-label matching.
function wrappedLabel(labels, ink, w, line) {
  const { x, y, width, height } = line;
  if (height < 14 || width < height * 0.8 || width > height * 6) return null;
  for (let j = Math.ceil(height * 0.37); j <= height * 0.63; j++) {
    const offset = (y + j) * w + x;
    if (ink.subarray(offset, offset + width).some(Boolean)) continue;
    const a = bounds(ink, w, x, y, x + width, y + j);
    const b = bounds(ink, w, x, y + j + 1, x + width, y + height);
    const h = Math.max(a.height, b.height);
    if (Math.min(a.height, b.height) < h * 0.78) break;
    const stride = a.width + b.width + Math.max(1, Math.round(h * 0.08));
    const joined = new Uint8Array(stride * h);
    for (const row of [a, b]) {
      for (let i = 0; i < row.height; i++) {
        const src = (row.y + i) * w + row.x;
        const dst = (h - row.height + i) * stride + (row === a ? 0 : stride - b.width);
        joined.set(ink.subarray(src, src + row.width), dst);
      }
    }
    const label = matchLabel(labels, joined, stride, { x: 0, y: 0, width: stride, height: h });
    if (label.score >= 0.45 && label.margin > 0.035) return label;
    break;
  }
  return null;
}

function atlas(symbols) {
  const size = 32,
    side = 44,
    cols = 64;
  const c = new OffscreenCanvas(cols * side, side),
    ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  const list = [];
  // Use the common kanji block and the kana block from the shared labels.
  const common = symbols.filter((ch, i) => ch.length === 1 && (i < 2999 || i >= 6359));
  const chars = [...latin, ...extras, ...common];

  for (const font of ['400', '700']) {
    ctx.font = font + ' ' + size + 'px ' + family;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const ink = new Uint8Array(c.width * c.height);
    for (let start = 0; start < chars.length; start += cols) {
      ctx.clearRect(0, 0, c.width, c.height);
      const band = chars.slice(start, start + cols);
      for (let k = 0; k < band.length; k++) ctx.fillText(band[k], (k + 0.5) * side, 34);
      const raw = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let k = 0; k < ink.length; k++) ink[k] = raw[k * 4 + 3] >= 48 ? raw[k * 4 + 3] : 0;
      for (let k = 0; k < band.length; k++) {
        const box = bounds(ink, c.width, k * side, 0, (k + 1) * side, side);
        if (!box) continue;
        const ch = band[k];
        const f = features(ink, c.width, box);
        const ratio = Math.log(box.width / box.height),
          height = box.height / size,
          width = box.width / size;
        const cost = /[ヷヸヹヺゕゖゎゐゑヮヰヱヵヶ]/.test(ch) ? 0.032 : 0;
        list.push({ ch, f, ratio, height, width, cost });
      }
    }
  }
  return list;
}
function nearest(glyphs, ink, w, box, H) {
  const obs = features(ink, w, box),
    ratio = Math.log(box.width / box.height);
  const choices = [];
  let best = -1,
    text = '?';
  for (const glyph of glyphs) {
    const dr = Math.abs(ratio - glyph.ratio);
    if (dr > 0.53) continue;
    const dw = Math.abs(box.width / H - glyph.width);
    const dh = Math.abs(box.height / H - glyph.height);
    if (dw > 0.42 || dh > 0.42) continue;
    const g = glyph.f;
    let sim = 0;
    for (let k = 0; k < N * N; k++) sim += g[k] * obs[k];
    const score = sim - 0.45 * dr * dr - 0.55 * (dw * dw + dh * dh) - glyph.cost;
    if (score > best - 0.2) choices.push({ text: glyph.ch, score });
    if (score > best) {
      best = score;
      text = glyph.ch;
    }
  }
  return {
    text,
    score: best,
    choices: choices
      .filter((c) => c.score > best - 0.2)
      .sort((a, b) => b.score - a.score)
      .slice(0, 16),
  };
}

// Jointly choose the cuts and glyphs. A low projection inside a character
// may separate radicals or it may be the join between two printed letters.
function partition(glyphs, ink, w, line) {
  const H = line.height * 1.09;

  const cols = new Int32Array(line.width + 1);
  for (let y = line.y; y < line.y + line.height; y++)
    for (let x = 0; x < line.width; x++) if (ink[y * w + line.x + x]) cols[x]++;
  const cuts = [0];
  for (let i = 1; i < line.width; i++) {
    if (!cols[i]) {
      while (i < line.width && !cols[i]) i++;
      cuts.push(i);
      continue;
    }
    if (i === cuts.at(-1) || cols[i] > H * 0.19 || cols[i - 1] < cols[i] || cols[i + 1] <= cols[i])
      continue;
    cuts.push(i);
  }
  cuts.push(line.width);
  const best = [{ value: 0 }];
  for (let i = 1; i < cuts.length; i++) {
    let winner = { value: -Infinity };
    const right = cuts[i];
    let last = right - 1;
    while (last > 0 && !cols[last]) last--;
    for (let j = i - 1; j >= 0; j--) {
      const left = cuts[j];
      if (last - left + 1 > H * 1.34 && j < i - 1) break;
      const box = bounds(ink, w, line.x + left, line.y, line.x + last + 1, line.y + line.height);
      if (!box) continue;
      let hit = nearest(glyphs, ink, w, box, H);
      const weight = box.width / H;
      const relativeY = (box.y - line.y) / line.height;
      if (
        weight > 0.28 &&
        weight < 0.68 &&
        box.height <= 0.18 * H &&
        relativeY > 0.24 &&
        relativeY < 0.68 &&
        box.area > box.width * box.height * 0.45
      )
        hit = { text: '-', score: 0.83, choices: [] };
      if (
        weight < 0.32 &&
        box.height > H * 0.5 &&
        box.width / box.height < 0.44 &&
        /[ljI亅」1!]/.test(hit.text)
      )
        hit.score = Math.max(hit.score, 0.65);

      const penalty =
        j && cols[left - 1] ? (Math.min(cols[left - 1], cols[left]) / H) * 0.26 + 0.015 : 0;
      const value = best[j].value + (hit.score - params.threshold) * (0.36 + weight) - penalty;
      if (value > winner.value) winner = { value, prev: j, box: { ...box, ...hit } };
    }
    best.push(winner);
  }
  const boxes = [];
  for (let i = best.length - 1; i; i = best[i].prev) boxes.push(best[i].box);
  return boxes.reverse();
}

// Distinguish the small ring (handakuten) from two short slashes. Allow
// the top of a ring to be broken on a low-resolution scan.
function ring(ink, w, { x, y, width, height }) {
  let openings = 0;
  for (let j = y; j < y + Math.ceil(height * 0.25); j++) {
    let l = x + width,
      r = x;
    for (let i = Math.ceil(x + width * 0.66); i < x + width; i++)
      if (ink[j * w + i]) {
        l = Math.min(l, i);
        r = i;
      }
    if (r - l < width * 0.13) continue;
    let gap = 0;
    for (let i = l; i < r; i++) if (!ink[j * w + i]) gap++;
    if (gap >= Math.max(1, width * 0.06)) openings++;
    else if (gap === 0 && openings >= Math.max(1.5, height * 0.065)) return true;
  }
  return false;
}
function assemble(ink, w, line, boxes) {
  let text = '';
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i],
      p = boxes[i - 1],
      n = boxes[i + 1];
    const em = line.height;
    const sides = (p?.text || '') + (n?.text || '');
    const katakana = /[ァ-ヺー]/.test(sides);
    const digits = /[0-9年月日-]/.test(sides);
    let ch = b.text;
    const has = (chars) => b.choices.find((c) => chars.includes(c.text));
    if (/[ビブバボベピプパポペ]/.test(ch)) {
      const i = 'ビブバボベピプパポペ'.indexOf(ch) % 5;
      if (ring(ink, w, b)) ch = 'ピプパポペ'[i];
    }
    if (katakana) {
      if (/[ヵヶ]/.test(ch) && b.height >= 0.75 * em) ch = ch === 'ヵ' ? 'カ' : 'ケ';
      if (b.height < em * 0.22 && b.width > em * 0.55) ch = 'ー';
      if (/[ヷヸヹヺ卜木へ力口二]/.test(ch)) {
        const matches = b.choices.filter((c) => /[ァ-ヴ]/.test(c.text));
        if (matches.length && matches[0].score > b.score - 0.19) {
          if (b.height < em * 0.83 && matches.some((c) => /[ァィゥェォ]/.test(c.text)))
            ch = matches.find((c) => /[ァィゥェォ]/.test(c.text)).text;
          else ch = matches[0].text;
        }
      }
    }
    if (/[0-9]/.test(sides) && b.height < em * 0.32 && b.width > em * 0.32) ch = '-';
    if (digits && b.width / b.height < 0.43 && b.height > em * 0.56 && /[ljI亅」1!]/.test(ch)) ch = '1';
    if (digits && /[OoCc]/.test(ch) && has('0')?.score > b.score - 0.12) ch = '0';
    if (ch === 'o' && b.height < em * 0.5 && /[ぁ-ん]/.test(sides)) ch = '。';
    if (ch === 'リ' && /[ぁ-ん]/.test(sides) && !katakana) ch = 'り';
    if (/[ぁ-ん]{2}/.test(sides) && has('と')?.score > b.score - 0.04 && ch === '上') ch = 'と';
    if (digits && has('年月日')?.score > b.score - 0.07) ch = has('年月日').text;
    if (katakana && ch === '/' && n?.text === 'レ' && n.x + n.width - b.x < em * 1.1) {
      ch = 'ル';
      i++;
    }
    if (
      p &&
      b.x - (p.x + p.width) > em * 0.34 &&
      !/[年月日]/.test(p.text + ch) &&
      !/^[ァ-ヺー]{2}$/.test(p.text + ch) &&
      (Math.min(p.width, b.width) > em * 0.32 || /[A-Za-z]/.test(ch))
    )
      text += ' ';
    b.text = ch;
    text += ch;
  }
  return text;
}

// Without a local Japanese font, reuse the normal per-cell OCR model.
function fallback(readLine, ink, w, line) {
  if (!readLine) return { text: '', confidence: 0 };
  const page = cellLine(ink, w, line);
  if (!page.count || page.count > 128) return { text: '', confidence: 0 };
  const text = readLine(page, page.lines[0])
    .map((row) => row.choices[0] || row.plain)
    .join('');
  return { text, confidence: 0.3 };
}

export function createPrinted(readLine, symbols) {
  const labels = labelAtlas();
  let glyphs;
  return (ink, w, h, box) => {
    const line = bounds(
      ink,
      w,
      Math.max(0, Math.round(box.x)),
      Math.max(0, Math.round(box.y)),
      Math.min(w, Math.round(box.x + box.width)),
      Math.min(h, Math.round(box.y + box.height)),
    );
    if (!line || line.area < 4 || line.height < 3) return { text: '', confidence: 0 };
    if (!labels.length) return fallback(readLine, ink, w, line);

    const label = wrappedLabel(labels, ink, w, line) || matchLabel(labels, ink, w, line);
    if (
      (label.score > 0.42 && label.margin > 0.035) ||
      (label.score > 0.57 && label.margin > 0.02) ||
      (label.score > 0.6 && label.text.length >= 5) ||
      (label.score > 0.32 && label.margin > 0.075 && line.height <= 15 && label.text.length >= 4)
    )
      return {
        text: label.text,
        field: true,
        confidence: Math.min(label.margin < 0.02 ? 0.45 : 1, label.score),
      };
    glyphs ??= atlas(symbols);
    if (!glyphs.length) return fallback(readLine, ink, w, line);
    const boxes = partition(glyphs, ink, w, line);

    const text = assemble(ink, w, line, boxes);
    return {
      text,
      confidence: Math.min(1, Math.max(0, boxes.reduce((sum, b) => sum + b.score, 0) / boxes.length)),
    };
  };
}
