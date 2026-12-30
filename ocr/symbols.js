import { maskOf, handInk } from './hand-lines-ink.js';
import { classify, letters } from './hand-script.js';

// A second pass on the real components of the line. Reuse the existing
// power-coded Latin model. Coordinates always refer to the source image.
export function rescanSymbols(page, pixels, w, h) {
  if (page.vertical || !page.text || page.text.length > 1700 || Math.min(w, h) < 100) return page;
  if (!/[a-zA-Z0-9０-９λμσθπ、。]/.test(page.text)) return page;
  const ink = maskOf(pixels, w, h, 34);
  const parts = handInk(pixels, w, h, ink.slice()).items;
  if (!parts.length || parts.length > 8000) return page;
  const memo = new Map();
  function read(box) {
    const { x, y, width, height } = box;
    const id = [x, y, width, height].join(',');
    if (memo.has(id)) return memo.get(id);
    if (
      x < 0 ||
      y < 0 ||
      x + width > w ||
      y + height > h ||
      width * height > 90000 ||
      memo.size >= 480
    )
      return ['', 0, 0];
    const v = classify({ ink, w }, box);
    const idx = Array.from({ length: v.length }, (_, i) => i)
      .sort((i, j) => v[j] - v[i])
      .slice(0, 5);
    const result = [idx.map((j) => letters[j]).join(''), ...idx.map((j) => v[j])];
    memo.set(id, result);
    return result;
  }
  const components = [];
  for (const a of parts) {
    if (a.size < 4) continue;
    const g = [a.l, a.t, a.cw, a.ch, a.area];
    if (a.area > 10 && a.size >= 6) g.read = () => read(asBox(g));
    components.push(g);
  }
  return rescan(page, components, (c) => read(c.box));
}

const median = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];
const latin = (c) => /^[a-zA-Z]$/.test(c);
const unit = (c) => /^[a-zA-Z0-9μ±σθλπ]$/.test(c);
const token = (c) => c.normalize('NFKC');
const money = (s) =>
  /型番|型名|品番|口座|コード|番号|暗証|認証|伝票|価格|金額|合計|小計|見積|ロット|SKU|ID[:=#]|No[.]|[¥$]|[0-9]円|携帯|電話|[0-9]{2,}[-(][0-9]{2,}/i.test(
    s,
  );
function expand(c, x, secondary) {
  const list = [...new Set([x, c.text, ...c.candidates])];
  if (secondary)
    for (const t of [...secondary].reverse()) {
      if (!list.includes(t)) list.splice(Math.min(3, list.length), 0, t);
    }
  const candidates = list.slice(0, 5);
  return candidates.join('') === c.candidates.join('')
    ? c
    : {
        ...c,
        text: x,
        candidates,
        confidence: x === c.text ? c.confidence : Math.min(0.55, c.confidence),
      };
}
const asBox = ([x, y, width, height]) => ({ x, y, width, height });
const tiny = (t, g) => ({ text: t, plain: t, candidates: [t], box: asBox(g), confidence: 0.5 });
function refineLine(l, items, visual) {
  const cells = l.characters,
    keys = cells.map((c) => token(c.text)),
    s = keys.join('');
  if (s.length !== cells.length || cells.length < 3 || money(s)) return l;
  const H = median(cells.map((c) => c.box.height));
  if (H < 12) return l;
  const out = [];
  let changes = 0;
  const emit = (text, b) => {
    out.push(tiny(text, b));
    changes++;
  };
  for (const [i, c] of cells.entries()) {
    let cur = c;
    const a = keys[i - 1],
      b = keys[i + 1],
      t = keys[i],
      L = s.slice(Math.max(0, i - 20), i),
      R = s.slice(i + 1, i + 20);
    const { x, y, width: W, height: h } = c.box,
      edge = x + W,
      to = cells[i + 1]?.box.x ?? edge + 0.55 * H;
    function swap(q) {
      const chosen = c.candidates.find((d) => token(d) === q);
      if (chosen && !(c.confidence > 0.9 && (latin(t) || /\d/.test(t)))) cur = expand(c, chosen);
    }
    // A comma-like symbol can be a small full stop or a horizontal dash.
    const A = unit(t) || unit(a) || unit(b) || /[、。ロー]/.test(t) ? visual(c) : ['', 0, 0];
    const [hit, best, second] = A;

    if (
      t === '、' &&
      c.plain === '。' &&
      h < 1.4 * W &&
      W < 1.43 * h &&
      c.candidates.includes('。') &&
      (!b || hit.slice(0, 3).match(/[oO0]/))
    )
      swap('。');
    if (
      t === '1' &&
      a === '1' &&
      x > cells[i - 1].box.x &&
      /^[るたて]/.test(R) &&
      /[でて]1$/.test(L) &&
      W < h * 0.37 &&
      cells[i - 1].box.width < h * 0.43 &&
      H > h * 0.85 &&
      x - cells[i - 1].box.x < h
    ) {
      if (out.at(-1)?.text === '1') {
        const previous = out.pop(),
          q = previous.box,
          box = {
            x: q.x,
            y: Math.min(q.y, y),
            width: x + W - q.x,
            height: Math.max(q.y + q.height, y + h) - Math.min(q.y, y),
          };
        out.push({ ...c, text: 'い', plain: 'い', box, candidates: ['い', '1'], confidence: 0.5 });
        changes++;
        continue;
      }
    }
    if (unit(t) || unit(a) || unit(b) || t === 'ロ' || t === 'ー') {
      // Require matching lower-case shape and a reduced x height before
      // changing a mixed-case acronym embedded in surrounding text.
      if (
        /[A-Z]/.test(t) &&
        c.candidates.includes(t.toLowerCase()) &&
        hit.includes(t.toLowerCase()) &&
        i > 0 &&
        i + 1 < cells.length
      ) {
        const cap = cells[i - 1].box.height;
        if (
          /^[A-Z]$/.test(a) &&
          /^[A-Z]$/.test(b) &&
          h < cap * 0.77 &&
          h < cells[i + 1].box.height * 0.81 &&
          hit.slice(0, 3).includes(t.toLowerCase()) &&
          c.confidence < 0.9
        )
          swap(t.toLowerCase());
      }
      if (
        /[A-Z]/.test(t) &&
        hit[0] === t.toLowerCase() &&
        best - second > 2 &&
        c.confidence < 0.91 &&
        c.candidates.includes(hit[0]) &&
        (/[A-Z]{2}$/.test(L) || /^[A-Z]{2}/.test(R)) &&
        /^[A-Z]+[A-Z][a-z]+\./.test(s.slice(s.lastIndexOf('の', i) + 1))
      )
        swap(hit[0]);

      if (/[、,。]/.test(t) && latin(a) && latin(b) && W >= 1.8 * h && hit[0] === '-' && best > 8)
        swap('-');
      if (
        t === '0' &&
        b === '/' &&
        R[1] === '(' &&
        latin(R[2]) &&
        /^[a-z]$/.test(R[2]) &&
        /[=(]$/.test(L) &&
        s.includes('=') &&
        c.confidence < 0.75 &&
        R.charCodeAt(4) === R.charCodeAt(2) + 1 &&
        hit.includes(R[2])
      )
        swap(R[2]);
      if (t === '、' && /^[A-Z]/.test(R) && /^[0-9]$/.test(a) && W > 1.75 * h && hit.includes('-'))
        swap('-');

      if (
        t === '0' &&
        /^[A-Z]{2}/.test(R) &&
        a === '(' &&
        c.candidates.includes('O') &&
        hit.includes('O') &&
        !/\d/.test(L)
      )
        swap('O');
      if (
        t === '1' &&
        /^[A-Z]{2}/.test(R) &&
        !unit(a) &&
        c.candidates.includes('I') &&
        hit.includes('I') &&
        c.confidence < 0.78
      )
        swap('I');
      if (
        t === 'ロ' &&
        b === 'ー' &&
        hit.includes('O') &&
        visual(cells[i + 1])[0][0] === 'H' &&
        visual(cells[i + 1])[1] > 10 &&
        cells[i + 1].candidates.includes('H') &&
        /吸収|バンド|酸化|化合|結合/.test(s)
      )
        swap('O');
      if (t === 'ー' && a === 'ロ' && out.at(-1)?.text === 'O' && hit[0] === 'H' && best > 10)
        swap('H');
      if (
        /^[a-zA-Z]$/.test(t) &&
        c.plain === c.candidates[1] &&
        latin(c.plain) &&
        c.plain.toLowerCase() !== t.toLowerCase() &&
        c.confidence < 0.78 &&
        hit.includes(c.plain) &&
        /[a-z]$/.test(L) &&
        /^[a-z]/.test(R) &&
        /^[A-Z]$/.test(c.plain) &&
        h > cells[i + 1].box.height * 1.32 &&
        h > cells[i - 1].box.height * 1.32
      )
        swap(c.plain);

      if (
        latin(t) &&
        latin(b) &&
        /^[A-Z]+$/.test(t + b) &&
        best >= 10 &&
        /^[A-Z]$/.test(c.plain) &&
        hit[0] === c.plain &&
        c.candidates[1] === c.plain &&
        /^[A-Z]{2}/.test(R)
      )
        swap(c.plain);
      if (
        latin(t) &&
        latin(c.plain) &&
        c.plain !== t &&
        c.candidates[1] === c.plain &&
        c.plain.toLowerCase() === t.toLowerCase()
      ) {
        const near = median(
          cells
            .slice(Math.max(0, i - 3), i + 4)
            .filter((q) => q !== c && latin(q.text))
            .map((q) => q.box.height),
        );
        if (
          t === t.toUpperCase() &&
          h < 0.77 * near &&
          /^[A-Z]{2}/.test(R) &&
          hit.slice(0, 2).includes(c.plain)
        )
          swap(c.plain);
        if (
          t === t.toLowerCase() &&
          h > 1.23 * near &&
          /[a-z]{2}$/.test(L) &&
          !latin(b) &&
          hit.slice(0, 3).includes(c.plain)
        )
          swap(c.plain);
      }
      if (
        /^[ァ-ヴーろム口目ス級]$/.test(t) &&
        c.candidates.slice(1, 3).includes(hit[0]) &&
        best >= 11 &&
        best - second > 2 &&
        /[A-Z]/.test(hit[0]) &&
        (latin(a) || latin(b))
      )
        swap(hit[0]);

      if (
        t === '0' &&
        hit.includes('O') &&
        /[A-Z]{2,}$/.test(L) &&
        !unit(b) &&
        !/[0-9][A-Z]+$/.test(L) &&
        c.confidence < 0.9
      )
        swap('O');
      if (
        t === '1' &&
        b === '=' &&
        !unit(a) &&
        hit.includes('I') &&
        !/^1=/.test(s) &&
        c.confidence < 0.98 &&
        /^[0-9]/.test(R.slice(1))
      )
        swap('I');
      if (
        (t === '十' || t === 't') &&
        latin(a) &&
        latin(b) &&
        /[(=]$/.test(L.slice(0, -1)) &&
        /^[a-z][)/]/.test(R) &&
        b.charCodeAt(0) === a.charCodeAt(0) + 1
      )
        swap('+');
      if ((t === '、' || t === '。') && latin(a) && latin(b) && W > 1.75 * h) swap('-');
      if (
        (t === '、' || t === '。') &&
        L.includes('(') &&
        R.includes(')') &&
        (/[a-zA-Z0-9]$/.test(L) || /^[a-zA-Z0-9]/.test(R))
      )
        swap(',');
      if (t === '。' && c.plain === '、' && h > 1.6 * W) swap('、');
      if (
        (t === 'ー' || t === '一') &&
        /^\d/.test(R) &&
        /[=]$/.test(L) &&
        hit[0] === '-' &&
        W > 2 * h
      )
        cur = expand(c, '-');
      if (
        t === '0' &&
        /\d$/.test(L) &&
        !unit(b) &&
        b !== '%' &&
        /[角温度回転]/.test(L + R) &&
        h < 0.59 * H &&
        y + 0.5 * h < cells[i - 1].box.y + 0.2 * cells[i - 1].box.height &&
        /^[oO0]/.test(hit)
      )
        cur = expand(c, '°');
      if (
        /^[ぁ-んァ-ヴ一-龯]$/.test(t) &&
        hit[0] !== '?' &&
        best > 9 &&
        (latin(a) || latin(b) || /[0-9]/.test(a + b)) &&
        c.confidence < 0.93
      )
        cur = expand(cur, cur.text, hit.slice(0, 2).replace('?', ''));
    }
    if (cur !== c) changes++;
    out.push(cur);
    if (!b || !/[a-zA-Z0-9)μλθπ]/.test(t) || to - edge > 1.85 * H || to < edge - 0.1 * H) continue;
    const right = cells[i + 1].box;
    const local = items.filter(
      (g) =>
        g[0] + 0.5 * g[2] >= edge - 0.24 * W &&
        g[0] + 0.5 * g[2] < to + 0.2 * right.width &&
        Math.abs(g[1] + g[3] / 2 - y - h / 2) < 1.08 * H,
    );
    for (const g of local) {
      const [u, v, d, e, area] = g;
      const offset = (v + 0.5 * e - y) / h,
        space = to - edge;
      if (area < 6 || u < edge - 0.4 * W || u + d > to + 0.35 * right.width) continue;
      const [letters = '', score = 0, runner = 0] = g.read ? g.read() : [];
      const isSup = offset < 0.23 && e < 0.73 * h && e > 0.19 * h && d < 0.7 * h;
      if (
        isSup &&
        /^[0-9]$/.test(t) &&
        !unit(b) &&
        b !== '%' &&
        b !== '°' &&
        u >= edge &&
        v + e < y + 0.31 * h &&
        /[0oO]/.test(letters[0] || '') &&
        d > 0.5 * e &&
        d < 1.7 * e &&
        offset < 0.1 &&
        /[度角回転温]/.test(L + R)
      ) {
        emit('°', g);
        break;
      }
      if (
        !/^[−-]/.test(R) &&
        offset < 0.36 &&
        e < 0.72 * h &&
        e > 0.26 * h &&
        /\d(?:cm|mm|km|mol|m|s|kg)$/.test(L + t) &&
        d > 0 &&
        e / d > 2.35 &&
        offset >= -0.28 &&
        letters.includes('1')
      ) {
        const dash = items.find(
          ([X, Y, width, height]) =>
            width > 2 * height &&
            X + width <= u &&
            X > edge - W * 0.66 &&
            Math.abs(Y + height / 2 - v - e / 2) < e * 0.35,
        );
        if (dash) {
          emit('−', dash);
          emit('1', g);
          break;
        }
      }
      if (
        isSup &&
        /^[0-9]/.test(letters) &&
        score > 10 &&
        score - runner > 1.5 &&
        /[a-zA-Z)]/.test(t) &&
        !unit(b) &&
        /[(=×μθπ/]/.test(L + R)
      ) {
        emit(letters[0], g);
        break;
      }
      if (
        t === 'A' &&
        b === '/' &&
        letters[0] === 'h' &&
        score > 11 &&
        u >= edge - 1 &&
        e > 0.6 * h &&
        e < 1.35 * h &&
        /[0-9]m?$/.test(L) &&
        d < h * 0.87 &&
        d > 0.16 * h
      ) {
        emit('h', g);
        break;
      }
      if (
        !unit(b) &&
        /^[)]/.test(letters) &&
        score > 9 &&
        e > 0.58 * h &&
        e < 1.7 * h &&
        offset > 0.25 &&
        offset < 0.8 &&
        L.includes('(') &&
        !R.includes(')') &&
        s.split('(').length > s.split(')').length
      ) {
        emit(')', g);
        break;
      }
      if (
        /^-/.test(R) &&
        letters[0] === '(' &&
        score > 10 &&
        R.includes(')') &&
        s.split('(').length < s.split(')').length
      ) {
        emit('(', g);
        break;
      }
      if (
        /^[a-zA-Z]$/.test(t) &&
        /^[a-z]$/.test(b) &&
        /^[a-z]$/.test(letters[0] || '') &&
        score > 12 &&
        score - runner > 2 &&
        u >= edge &&
        u + d <= to &&
        e > 0.5 * h &&
        e < 1.4 * h &&
        offset > 0.31 &&
        offset < 0.72
      ) {
        emit(letters[0], g);
        break;
      }
      if (u < edge - 0.12 * H || u + d > to + 0.12 * H || space < 0.06 * H) continue;
      if (
        latin(t) &&
        latin(b) &&
        /^[a-z]/.test(b) &&
        d > 2 * e &&
        offset > 0.86 &&
        offset < 1.27 &&
        score > 8 &&
        letters[0] === '-'
      ) {
        emit('_', g);
        break;
      }
      if (
        /[λμθπ]/.test(t) &&
        latin(b) &&
        d > 2.2 * e &&
        offset > 0.86 &&
        offset < 1.27 &&
        letters[0] === '-'
      ) {
        emit('_', g);
        break;
      }
      if (
        latin(t) &&
        latin(b) &&
        offset > 0.22 &&
        offset < 0.67 &&
        d < 0.23 * H &&
        e < 0.25 * H &&
        d > 0.05 * H &&
        e > 0.05 * H &&
        area > 0.38 * d * e &&
        /[(=×/]/.test(L + R)
      ) {
        emit('·', g);
        break;
      }
      if (
        latin(t) &&
        latin(b) &&
        offset > 0.75 &&
        offset < 1.17 &&
        d < 0.27 * H &&
        e < 0.42 * H &&
        e > 0.11 * H &&
        L.includes('(') &&
        R.includes(')')
      ) {
        emit(',', g);
        break;
      }
    }
  }
  return changes ? { ...l, characters: out, text: out.map((c) => c.text).join('') } : l;
}
function rescan(page, items, visual) {
  if (!page.text || page.text.length > 1700 || items.length > 8000) return page;
  const lines = page.lines.map((l) => refineLine(l, items, visual));
  if (lines.every((l, i) => l === page.lines[i])) return page;
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
