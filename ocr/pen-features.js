import { head } from './pen-graph.js';
import { classify, letters } from './hand-script.js';

const scripts = [
  /^\p{Script=Han}$/u,
  /^[ぁ-ゖ]$/u,
  /^[ァ-ヺー]$/u,
  /^[0-9]$/,
  /^[A-Z]$/,
  /^[a-z]$/,
  /^[。、・.,]$/u,
];
function type(c) {
  if (!c) return 0;
  const script = scripts.findIndex((re) => re.test(c));
  return script < 0 ? 8 : script + 1;
}
const code = (c) => (c ? c.charCodeAt(0) : 0);
const bits = (i) => [
  +(i === 1),
  +(i === 2),
  +(i === 3),
  +(i === 4),
  +(i === 5),
  +(i === 6),
  +(i === 7),
  +(i === 8),
];
const kanaArray = 'あいうえおつやゆよわアイウエオツヤユヨワ';
const smallArray = 'ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ';
const variants = new Map();
for (const pair of [
  'の0oO',
  'しレL',
  'ロ口',
  '力カ',
  '夕タ',
  'ー一-',
  'エ工',
  '二ニ=',
  'ヘへ',
  'リり',
  '卜ト',
  'ハ八',
  'イ入',
  '、。.,・',
  'っつ',
  'ッツ',
  'ヶケ',
]) {
  for (const c of pair) variants.set(c, pair);
}
const rank = (b, c) => {
  const i = b?.choices.indexOf(c) ?? -1;
  return i < 0 ? 0 : 1 / (1 + i);
};
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const voiced = (c) => c.normalize('NFD').length === 2;

function suggest(set, c) {
  if (!c || c === '□' || c === 'REJECT' || c.length !== 1) return;
  set.add(c);
  const i = kanaArray.indexOf(c),
    j = smallArray.indexOf(c);
  if (i >= 0) set.add(smallArray[i]);
  if (j >= 0) set.add(kanaArray[j]);
  if (voiced(c)) set.add(c.normalize('NFD')[0]);
  if (
    /^[かきくけこさしすせそたちつてとはひふへほカキクケコサシスセソタチツテトハヒフヘホ]$/.test(c)
  )
    set.add((c + '\u3099').normalize('NFC'));
  for (const q of variants.get(c) ?? []) set.add(q);
}

export function statistics(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const counts = new Map();
  if (bytes.length % 5) throw new Error('Bad pen counts');
  for (let off = 0; off < bytes.length; off += 5)
    counts.set(v.getUint32(off, true), v.getUint8(off + 4) / 48);
  return (a, b) => counts.get(code(a) * 65536 + code(b)) ?? 0;
}

function peakInfo(p, b, c, side) {
  if (!p) return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const val = p.scores.get(c) ?? 0;
  return [
    p.strength / 2,
    +(p.c === c),
    val / 2,
    Math.exp((-Math.abs(p.mid - b.x - b.width / 2) * 5) / side),
    clamp(Math.log((val + 0.002) / (p.strength + 0.002)) * 0.35, -2, 0),
    clamp(Math.log(b.width / p.width), -2, 2),
    +(p.c === '□'),
    +(type(c) === type(p.c)),
    p.v / 3,
    +((p.c === '□' && type(c) === 1) || p.c === c),
  ];
}
function latin(line, graph, e) {
  const b = e.box;
  if (graph.vertical || b.width > 1.55 * graph.side || b.width < 2 || b.height < 2) return null;
  const raw = classify(line, b);
  let best = -Infinity,
    idx = 0;
  for (let k = 0; k < 76; k++)
    if (raw[k] > best) {
      best = raw[k];
      idx = k;
    }
  return { best, top: letters[idx], raw };
}
const ids = new WeakMap();

export function features(line, graph, e, reader, count) {
  const { side: s, base, spans, vertical } = graph;
  const { box: b, first: i, last: j, base: own, raw, initial, ink, pen, opt } = e;
  const { symbols, prior, conditional, unknown } = reader.language;
  if (!ids.has(symbols)) ids.set(symbols, new Map(symbols.map((s, i) => [s, i])));
  const lookup = ids.get(symbols);
  const vision = raw ?? opt?.vision ?? e.checked ?? own;
  const scores = vision?.scores?.slice(0, 10) ?? [];
  const z = scores[0]?.score ?? 0;
  const choices = new Set();
  const add = (c) => {
    if (c && c !== '□' && c !== 'REJECT' && c.length === 1) choices.add(c);
  };
  for (const source of [own, raw, initial, opt?.vision, e.checked]) {
    if (!source) continue;
    suggest(choices, head(source));
    source.choices.slice(0, source === own || source === raw ? 5 : 3).forEach(add);
  }
  for (const q of scores) if (z - q.score < 4.2) add(symbols[q.id]);
  for (const p of [pen, ink]) {
    if (!p) continue;
    suggest(choices, p.c);
    p.ranked.slice(0, 4).forEach(add);
  }
  const l = latin(line, graph, e);
  if (l && l.best > l.raw[76] - 6) {
    add(l.top);
    for (let k = 0; k < 76; k++) if (l.raw[k] > l.best - 2.4) add(letters[k]);
  }
  if(e.links)for(const [ch,v]of e.links)if(v.extra&&!v.slow)add(ch);
  if (!choices.size) add(head(base[i]));
  for (const q of [head(own), pen?.c, l?.top]) {
    if (q && /^[A-Za-z]$/.test(q)) {
      add(q.toUpperCase());
      add(q.toLowerCase());
    }
  }
  if (pen?.c && /^[,.。、]$/.test(pen.c)) for (const q of '.,。、') add(q);
  if (b.width > 1.6 * b.height && b.width > 0.45 * s) add('→');
  if(e.links)for(const [ch,v]of e.links)if(v.slow&&!choices.has(ch)){
    add(ch);
    // Expanded visual hypotheses receive a prior penalty for their distance
    // from the first observation, instead of the tied "outside top 10" value.
    v.cost=.5*Math.max(0,v.gap-4.2);
  }
  const W = b.width / s,
    H = b.height / s;
  if (Math.max(W, H) < 0.53) {
    for (const q of '。、・.,') add(q);
    if (own && base.length > 1) choices.add('');
  }
  if (H < 0.4 && W > 0.32) for (const q of 'ー一-') add(q);
  const mid = b.x + b.width / 2;
  const left = head(base[i - 1]),
    right = head(base[j + 1]);
  const priorHead = head(base[i]);
  const id = (c) => lookup.get(c) ?? unknown;
  const [A, B, D, E] = [head(base[i - 2]), left, right, head(base[j + 2])].map(id);
  const a = spans[i],
    d = spans[j];
  const sideAxis = vertical ? line.w : line.h;
  let same = 0;
  for (const g of base.slice(i, j + 1)) same += g.confidence;
  const script = (t) => bits(type(t));
  const adjacent = graph.real.filter(
    (p) => Math.abs(p.mid - mid) < s * 1.82 && p.strength > 0.7 && p !== pen,
  );
  const lo = adjacent.filter((q) => q.mid < mid).at(-1)?.c ?? '';
  const hi = adjacent.find((q) => q.mid >= mid)?.c ?? '';
  const before = spans[i - 1],
    after = spans[j + 1];
  const sameHeight = (q) => (q ? Math.min(1, Math.abs(q.height - b.height) / s) : 1);
  const first = vertical ? b.y : b.x,
    top = vertical ? b.x : b.y,
    dx = vertical ? b.height : b.width,
    dy = vertical ? b.width : b.height;
  let area = 0,
    corner = 0,
    inner = 0,
    m0 = 0,
    m1 = 0;
  for (let y = top; y < top + dy; y++)
    for (let x = first; x < first + dx; x++) {
      if (!line.ink[y * line.w + x]) continue;
      area++;
      const u = (x - first + 0.5) / dx,
        v = (y - top + 0.5) / dy;
      if (u > 0.62 && v < 0.38) corner++;
      if (u > 0.26 && u < 0.74 && v > 0.26 && v < 0.74) inner++;
      m0 += u;
      m1 += v;
    }
  const norm = Math.max(area, 1);
  const common = [
    +vertical,
    W,
    H,
    (b.y + b.height / 2 - sideAxis / 2) / s,
    Math.min(2, b.width / b.height),
    i === 0 ? 1 : clamp((b.x - spans[i - 1].x - spans[i - 1].width) / s, 0, 1),
    j === base.length - 1 ? 1 : clamp((spans[j + 1].x - b.x - b.width) / s, 0, 1),
    (b.x - a.x) / s,
    (d.x + d.width - b.x - b.width) / s,
    +(i === 0),
    +(j === base.length - 1),
    +!!own,
    +!!raw,
    +!!initial,
    +!!opt,
    Math.min(j - i, 2),
    same / (j - i + 1),
    a.width / s,
    a.height / s,
    vision?.confidence ?? 0,
    z / 10,
    Math.min(2, (z - (scores[1]?.score ?? z)) * 0.4),
    opt?.bound ?? 0,
    opt?.center ?? 0,
    opt?.latin ?? 0,
    opt?.stop ?? 0,
    clamp(opt?.cost ?? 0, 0, 2),
    l ? clamp((l.best - l.raw[76]) / 6, -2, 2) : 0,
    +((pen && ink && pen.c === ink.c) || false),
    ...script(priorHead),
    ...script(left),
    ...script(right),
    ...script(lo),
    ...script(hi),
    +!!e.checked,
    +(pen?.c === head(own)),
    Math.min(2, (b.y + b.height) / s),
    sameHeight(before),
    sameHeight(after),
    area / (dx * dy),
    (corner / norm) * 4,
    (inner / norm) * 2,
    m0 / norm,
    m1 / norm,
  ];
  const list = [];
  for (const c of choices) {
    const k = id(c),
      kind = type(c);
    const idx = scores.findIndex((q) => q.id === k);
    const optScore = idx < 0 ? -2 : clamp((scores[idx].score - z) * 0.4, -2, 0);
    const letter = c ? letters.indexOf(c) : -1;
    const log = Math.log(prior[k]);
    const aPair = reader.pair(left, c),
      bPair = reader.pair(c, right);
    const vector = [
      ...common,
      ...bits(kind),
      +!c,
      +(c === priorHead),
      +(head(own) === c),
      +(c === head(raw)),
      +(c === head(initial)),
      rank(own, c),
      rank(raw, c),
      rank(initial, c),
      rank(opt?.vision, c),
      +(idx === 0),
      optScore,
      idx < 0 ? 0 : 1 / (1 + idx),
      +(c === l?.top),
      l && letter >= 0 ? clamp((l.raw[letter] - l.best) / 5, -2, 0) : -2,
      +(type(left) === kind),
      +(type(right) === kind),
      +(type(priorHead) === kind),
      +(priorHead.normalize('NFD')[0] === c.normalize('NFD')[0]),
      +voiced(c),
      +(!!c && smallArray.includes(c)),
      +(k >= 2965 && k < 6355),
      +('ー・、。'.includes(c) && !!c),
      ...peakInfo(pen, b, c, s),
      ...peakInfo(ink, b, c, s),
      (log + 9) / 4,
      (conditional(A, B, k) - log) / 4,
      (conditional(B, k, D) - Math.log(prior[D])) / 4,
      (conditional(k, D, E) - Math.log(prior[E])) / 4,
      aPair * 0.4,
      bPair * 0.4,
      count('', c),
      count(left, c),
      right ? count(c, right) : 0,
      +(!!c && type(lo) === kind),
      +(!!c && type(hi) === kind),
      +(c === ','),
      +(c === '.'),
      +(c === '、'),
      +(c === '。'),
      +(c === 'ー'),
      +(c === 'っ' || c === 'ッ'),
      +(c === '0'),
      +(c === '1'),
      +(c === 'o' || c === 'O'),
      +(c === '→'),
      +((c && pen && c.toLowerCase() === pen.c.toLowerCase()) || false),
      +!!pen && c === pen.c ? clamp(1 - (Math.abs(pen.mid - mid) / s) * 4, 0, 1) : 0,
    ];
    list.push({ c, vector });
  }
  return list;
}
