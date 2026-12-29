import { decode, linear, project, table } from './models.js?v=6';

// Exact same vocabulary order as textfit.py. Only the first four characters
// after, and the last four before, the target are used.
const punctuation = '。、！？「」『』（）：； ・〜…';
const V = 6541 + Array.from(punctuation).length + 3,
  G = Math.ceil(V / 10);
const UNK = V - 3,
  START = V - 2,
  END = V - 1;

function trigram({ block, amp, q, g }) {
  // Most prefixes never occur for a single input. Decode sparse rows lazily.
  const cache = new Map();
  function row(prefix) {
    if (cache.has(prefix)) return cache.get(prefix);
    let lo = 0,
      hi = block.length,
      base = prefix * G;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (block[mid] < base) lo = mid + 1;
      else hi = mid;
    }
    const counts = new Map();
    let total = 0;
    for (let i = lo; i < block.length && block[i] < base + G; i++) {
      const start = (block[i] - base) * 10,
        amount = (amp[i] / 12) * Math.LN2;
      for (let j = 0; j < 10 && start + j < V; j++) {
        let value = 0;
        for (let b = 0; b < 8; b++) value += table[q[i * 8 + b] * 10 + j] * g[b];
        const count = Math.round(Math.expm1(Math.min(1, Math.max(0, value)) * amount));
        if (count) {
          counts.set(start + j, count);
          total += count;
        }
      }
    }
    const result = { counts, total };
    if (cache.size > 2048) cache.clear();
    cache.set(prefix, result);
    return result;
  }
  const unigram = row(V * V + V);
  const prior = Float64Array.from(
    { length: V },
    (_, i) => ((unigram.counts.get(i) || 0) + 0.3) / (unigram.total + V * 0.3),
  );
  function conditional(a, b, c) {
    const bi = row(V * V + b);
    const p = ((bi.counts.get(c) || 0) + 8 * prior[c]) / (bi.total + 8);
    const tri = row(a * V + b);
    return Math.log(((tri.counts.get(c) || 0) + 4 * p) / (tri.total + 4));
  }
  return { prior, conditional };
}

// Gaussian CDF, evaluated via the polynomial approximation of erf.
function gelu(t) {
  const x = Math.abs(t) * Math.SQRT1_2,
    p = 1 / (1 + 0.3275911 * x);
  const tail =
    ((((1.061405429 * p - 1.453152027) * p + 1.421413741) * p - 0.284496736) * p + 0.254829592) *
    p *
    Math.exp(-x * x);
  return 0.5 * t * (1 + Math.sign(t) * (1 - tail));
}
function predictor(model) {
  const embed = decode(model, 'e'),
    first = decode(model, '0'),
    second = decode(model, '4');
  if (embed.cols !== V) throw new Error('Invalid vocabulary');
  return (context, ids) => {
    const x = new Float32Array(context.length * 40);
    for (let j = 0; j < context.length; j++)
      for (let i = 0; i < 40; i++) x[j * 40 + i] = embed.w[i * V + context[j]];
    const out = project(linear(linear(x, first, gelu), second), model.q, 182);
    const scores = ids.map((id) => {
      const j = id >= 6359 && id < 6540 ? id - 6358 : 0;
      return 0.22 * out[j] - 0.95 * model.prior[j];
    });
    const max = Math.max(...scores);
    return scores.map((s) => Math.max(-12, s - max));
  };
}

export async function loadLanguage({ labels, load, profile }) {
  const vocab = new Map([...labels, ...punctuation].map((ch, i) => [ch, i]));
  const codes = (s) => Array.from(s.normalize('NFC'), (ch) => vocab.get(ch) ?? UNK);
  const [lm, short, long] = await Promise.all([
    load('language').then(trigram),
    load('cloze').then(predictor),
    load('long').then(predictor),
  ]);
  // The shortened predictors are calibrated together with the smaller
  // trigram table. Keep the original NPZ scoring path for comparisons.
  const single = profile === 'single-v1' || profile === 'single-v2';
  const slim = profile === 'dct-v1';
  const katakana = (id) => /^[ァ-ヿ]$/u.test(labels[id]);
  return (picks, left, right) => {
    const ctx = [
      ...[START, START, START, START, ...codes(left)].slice(-4),
      ...[...codes(right), END, END, END, END].slice(0, 4),
    ];
    const around = ctx.slice(2, 6),
      [a, b, d, e] = around;
    const continuation = single ? 4 * (Number(katakana(b)) + Number(katakana(d))) : 0;
    const ids = picks.map((r) => r.id),
      s = short(around, ids),
      l = long(ctx, ids);
    return picks
      .map(({ id, score }, i) => {
        const neighborhood =
          lm.conditional(a, b, id) +
          lm.conditional(b, id, d) +
          lm.conditional(id, d, e) -
          0.8 * Math.log(lm.prior[id]);
        return {
          id,
          score: single
            ? score +
              0.4 * neighborhood +
              0.4 * s[i] +
              0.1 * l[i] +
              (katakana(id) ? continuation : 0)
            : score + (slim ? 0.5 : 0.4) * neighborhood + 0.3 * s[i] + (slim ? 0.1 : 0.2) * l[i],
        };
      })
      .sort((a, b) => b.score - a.score);
  };
}

// Shared models for unlabelled lines. The longer predictor is only needed
// when the user supplies the surrounding characters.
export async function loadLineModels({ labels, load }) {
  const [lm, boost] = await Promise.all([
    load('language').then(trigram),
    load('cloze').then(predictor),
  ]);
  return { ...lm, boost, unknown: UNK, symbols: [...labels, ...punctuation] };
}
