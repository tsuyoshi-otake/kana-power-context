import { decode, linear, project } from './models.js?v=5';

const hira =
  'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん';
const kana = [...hira, ...Array.from(hira, (ch) => String.fromCodePoint(ch.codePointAt(0) + 96))];
const relu = (x) => Math.max(0, x);
const shifts = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

function runtime(wasm) {
  const { memory, conv, __heap_base } = wasm;
  let offset = __heap_base.value;
  function alloc(n) {
    const a = new Float32Array(memory.buffer, offset, n);
    offset += n * 4;
    return a;
  }
  // Reuse scratch memory across the three networks and all nine views.
  const input = alloc(66 * 66 * 32),
    output = alloc(64 * 64 * 32);
  function convolution(layer, k, stride = 1, pad = 1) {
    const { rows: co, cols, w, bias } = layer,
      ci = cols / (k * k);
    if (!Number.isInteger(ci) || co % 8 !== 0 || bias.length !== co)
      throw new Error('Invalid filter');
    const bank = alloc(w.length),
      b = alloc(co);
    b.set(bias);
    for (let t = 0, d = 0; t < k * k; t++)
      for (let i = 0; i < ci; i++)
        for (let j = 0; j < co; j++) {
          bank[d++] = w[j * cols + i * k * k + t];
        }
    return (frame) => {
      const { x, n, c } = frame;
      const width = n + 2 * pad,
        out = Math.floor((width - k) / stride) + 1;
      if (
        c !== ci ||
        n * n * c !== x.length ||
        out <= 0 ||
        out % 2 ||
        width * width * ci > input.length ||
        out * out * co > output.length
      )
        throw new Error('Invalid convolution shape');
      if (!pad) input.set(x);
      else {
        input.fill(0, 0, width * width * ci);
        for (let j = 0; j < n; j++)
          input.set(x.subarray(j * n * ci, (j + 1) * n * ci), ((j + pad) * width + pad) * ci);
      }
      conv(
        input.byteOffset,
        bank.byteOffset,
        b.byteOffset,
        output.byteOffset,
        width,
        ci,
        co,
        k,
        stride,
        out,
      );
      return { x: output.subarray(0, out * out * co), n: out, c: co };
    };
  }
  return convolution;
}

function pool({ x, n, c }) {
  const side = n / 2;
  for (let i = 0, p = 0; i < n; i += 2)
    for (let j = 0; j < n; j += 2) {
      const start = (i * n + j) * c;
      for (let k = start; k < start + c; k++)
        x[p++] = Math.max(x[k], x[k + c], x[k + n * c], x[k + n * c + c]);
    }
  return { x: x.subarray(0, side * side * c), n: side, c };
}
function flatten({ x, n, c }, average) {
  const y = new Float32Array(average ? c : n * n * c);
  for (let j = 0; j < n * n; j++)
    for (let i = 0; i < c; i++) {
      if (average) y[i] += x[j * c + i] / (n * n);
      else y[i * n * n + j] = x[j * c + i];
    }
  return y;
}

// Separable inverse 3x3 DCT. Coefficients use the same signed-power
// decoder as every other layer. Reconstruct once before the Wasm copy.
const basis = [
  [1, 1, 1],
  [1, 0, -1],
  [1, -2, 1],
].map((v, i) => v.map((x) => Math.fround(x / Math.fround(Math.sqrt([3, 2, 6][i])))));

export function filter(model, key) {
  const prefix = 'b' + key.replace('features.', '').replace('.', '') + '_';
  if (!model[prefix + '0q']) return decode(model, key, true);
  const bias = model[key + '.bias'];
  let w;
  for (let band = 0; band < 9; band++) {
    if (!model[prefix + band + 'q']) continue;
    const part = decode(model, prefix + band);
    w ??= new Float32Array(part.w.length * 9);
    if (part.rows !== bias.length || part.w.length * 9 !== w.length)
      throw new Error('Invalid DCT shape ' + key);
    const y = basis[Math.floor(band / 3)],
      x = basis[band % 3];
    const weights = y.flatMap((a) => x.map((b) => Math.fround(a * b)));
    for (let j = 0, p = 0; j < part.w.length; j++)
      for (let u = 0; u < 9; u++, p++) w[p] += part.w[j] * weights[u];
  }
  return { w, rows: bias.length, cols: w.length / bias.length, bias };
}

function createNetwork(model, kind, conv) {
  const layers = [];
  const base = kind === 'base';
  const add = (key, k = 3, s = 1, p = 1) =>
    layers.push(conv(base ? filter(model, key) : decode(model, key), k, s, p));
  let dense;
  if (base) {
    for (let i = 0; i < 5; i++) {
      add('features.' + i + '.0');
      add('features.' + i + '.3');
      if (i < 4) layers.push(pool);
    }
    dense = decode(model, 'classifier.0', true);
  } else if (kind === 'lo') {
    add('0', 5, 2, 2);
    add('1');
    layers.push(pool);
    add('3');
    add('4');
    layers.push(pool);
    add('6', 3, 1, 0);
    dense = decode(model, '9');
  } else {
    add('0');
    layers.push(pool);
    add('2');
    add('3');
    layers.push(pool);
    add('5');
    add('6', 3, 1, 0);
    layers.push(pool);
    dense = decode(model, '10');
  }
  function forward(x) {
    const frame = layers.reduce((r, fn) => fn(r), { x, n: base ? 64 : 32, c: 1 });
    return linear(flatten(frame, base), dense, relu);
  }
  if (base) return (x) => project(forward(x), model.readout, 6541);
  return (small) => {
    const average = new Float32Array(384);
    for (const [dy, dx] of shifts) {
      const shifted = new Float32Array(1024);
      for (let i = 0; i < 32; i++)
        for (let j = 0; j < 32; j++) {
          const y = i - dy,
            x = j - dx;
          if (y >= 0 && y < 32 && x >= 0 && x < 32) shifted[i * 32 + j] = small[y * 32 + x];
        }
      const features = forward(shifted);
      for (let i = 0; i < 384; i++) average[i] += features[i] / 9;
    }
    const z = project(average, model.seed, 93);
    return z.slice(0, 92).map((v) => (v - z[92]) * 0.42);
  };
}

export async function loadVision({ labels, load, read }) {
  const [wasm, main, lo, hi] = await Promise.all([
    read('web/conv.wasm').then((bytes) => WebAssembly.instantiate(bytes)),
    load('power_ascii'),
    load('fold5'),
    load('hi_5'),
  ]);
  const conv = runtime(wasm.instance.exports);
  const slim = !!main.b30_0q;
  const single = !!main.b20_0q;
  const backbone = createNetwork(main, 'base', conv);
  const first = createNetwork(lo, 'lo', conv),
    second = createNetwork(hi, 'hi', conv);
  const ids = kana.map((ch) => labels.indexOf(ch));
  return (big, small, balanced = false) => {
    if (big.length !== 4096 || small.length !== 1024) throw new Error('Image dimensions');
    const unit = (a) => Float32Array.from(a, (n) => n / 255);
    const z = backbone(unit(big)),
      x = unit(small);
    const d1 = first(x),
      d2 = second(x);
    const d = d1.map((t, i) => (single ? 0.65 * t + 0.35 * d2[i] : (t + d2[i]) * 0.5));
    let gap = Math.min(
      balanced ? 3.5 : slim ? 5.5 : 7.6,
      Math.max(-4, (balanced ? 1 : 1.8) * Math.max(...d) + (balanced ? 0 : 2.5)),
    );
    const internal = ids.map((k, i) => z[k] * (slim && !balanced ? 0.25 : 0.125) + d[i]);
    const best = Math.max(...internal);
    if (single && !balanced) {
      // Only promote the kana group strongly when its own top two
      // candidates are well separated. Keep all 6,541 scores available.
      const first = internal.indexOf(best);
      let next = -Infinity;
      for (let i = 0; i < internal.length; i++) if (i !== first) next = Math.max(next, internal[i]);
      gap = Math.min(5.5, 2 + best - next, Math.max(-4, 0.75 * Math.max(...d) + 2.5));
    }
    const offset = Math.max(...ids.map((k) => z[k])) - best + gap;
    for (let i = 0; i < ids.length; i++) z[ids[i]] = internal[i] + offset;
    return z;
  };
}
export function rank(scores) {
  return Array.from(scores, (score, id) => ({ id, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 48);
}
