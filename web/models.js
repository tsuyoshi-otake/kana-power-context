import { unpack } from './packed.js?v=3';

// One byte indexes the signed low 64 bits of eleven through twenty powers.
// Convert to a floating point weight only after the integer truncation.
export const table = new Float64Array(2560);
for (let i = 0; i < 256; i++) {
  for (let j = 0; j < 10; j++) {
    table[10 * i + j] = Number(BigInt.asIntN(64, BigInt(i) ** BigInt(11 + j))) / 2 ** 63;
  }
}
const ftable = new Float32Array(table);
const f = Math.fround;

export async function fetchBytes(path) {
  // Revalidate the pair that must change together across single-model releases.
  const refresh = path === 'web/single.json' || path === 'models/packed/single/power_ascii.kpc';
  const response = await fetch(
    new URL('../' + path, import.meta.url),
    refresh ? { cache: 'no-cache' } : undefined,
  );
  if (!response.ok) throw new Error(path + ' (HTTP ' + response.status + ')');
  return new Uint8Array(await response.arrayBuffer());
}

export function openModels(read = fetchBytes, compact = false) {
  return openArchive(read, compact, compact);
}

// Keep the unmodified Python archives available as a reference for packing
// and byte-for-byte comparisons. They are never included in the browser SDK.
export function openNPZ(read, compact) {
  return openArchive(read, compact, false);
}

export function openSingle(read = fetchBytes) {
  return openArchive(read, true, true, true);
}

function expandLabels(runs) {
  const labels = [];
  for (let [code, tail] of runs) {
    labels.push(String.fromCodePoint(code));
    for (const byte of atob(tail)) labels.push(String.fromCodePoint((code += byte.charCodeAt(0))));
  }
  return [...labels, 'REJECT'];
}

async function openArchive(read, compact, packed, single = false) {
  const json = async (path) => JSON.parse(new TextDecoder().decode(await read(path)));
  const [manifest, original] = single
    ? [await json('web/single.json')]
    : await Promise.all([
        json(packed ? 'web/packed.json' : compact ? 'web/compact.json' : 'web/manifest.json'),
        json('data/KanjiDNN_v4_classes.json'),
      ]);
  const labels = single ? expandLabels(manifest.runs) : original;
  let language;
  if (labels.length !== 6541 || labels[6540] !== 'REJECT')
    throw new Error('クラス表を確認できません');
  async function load(name) {
    const image = single && ['power_ascii', 'fold5', 'hi_5'].includes(name);
    const meta =
      single && !image ? (await (language ??= json('web/packed.json')))[name] : manifest[name];
    if (!meta?.sha256) throw new Error('Unknown model ' + name);
    const raw = await read(
      packed
        ? (image ? 'models/packed/single/' : 'models/packed/') + name + '.kpc'
        : (compact ? 'models/compact/' : 'models/') + name + '.npz',
    );
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
    const sha = Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('');
    if (sha !== meta.sha256) throw new Error(name + ' のチェックサムが一致しません');
    if (packed) return unpack(raw, table);
    const out = Object.create(null);
    await Promise.all(
      Object.entries(meta.arrays).map(async ([key, [offset, length, header, type]]) => {
        let bytes = new Uint8Array(raw.buffer, raw.byteOffset + offset, length);
        if (header) {
          const stream = new Blob([bytes])
            .stream()
            .pipeThrough(new DecompressionStream('deflate-raw'));
          bytes = new Uint8Array(await new Response(stream).arrayBuffer(), header);
        }
        if (type === '|u1') out[key] = bytes;
        else if (type === '<f4') out[key] = new Float32Array(bytes.slice().buffer);
        else if (type === '<i8')
          out[key] = Float64Array.from(new BigInt64Array(bytes.slice().buffer), Number);
        else throw new Error('Unsupported dtype ' + type);
      }),
    );
    if (meta.biases) {
      for (const [key, [start, size]] of Object.entries(meta.biases)) {
        out[key] = new Float32Array(out.graph.slice(start, start + size).buffer);
      }
      delete out.graph;
    }
    if (out.delta) return unpackLanguage(out);
    return out;
  }
  return { labels, load, read, profile: manifest.profile };
}

// Stored by bank, group of 10 output channels, input coordinate. The last
// group can contain padding. Match the float32 multiply-add steps in power.py.
export function decode(model, key, base = false) {
  const codes = model[key + (base ? '.weight.seed' : 'q')];
  const gains = model[key + (base ? '.weight.gain' : 'g')];
  const scale = model[key + (base ? '.weight.scale' : 's')];
  const rows = scale.length,
    stride = codes.length / gains.length;
  const cols = stride / Math.ceil(rows / 10);
  if (!Number.isInteger(cols)) throw new Error('Invalid shape ' + key);
  const w = new Float32Array(rows * cols);
  for (let bank = 0; bank < gains.length; bank++) {
    const gain = gains[bank];
    for (let i = 0; i < rows; i += 10) {
      const count = Math.min(rows - i, 10);
      const start = bank * stride + (i / 10) * cols;
      for (let j = 0; j < cols; j++) {
        const t = codes[start + j] * 10;
        for (let k = 0, p = i * cols + j; k < count; k++, p += cols)
          w[p] += f(ftable[t + k] * gain);
      }
    }
  }
  for (let i = 0, p = 0; i < rows; i++) for (let j = 0; j < cols; j++, p++) w[p] *= scale[i];
  return { w, rows, cols, bias: model[key + (base ? '.bias' : 'b')] };
}

export function linear(x, layer, activation) {
  const { w, rows, cols, bias } = layer;
  if (cols !== x.length) throw new Error('Invalid dense input');
  const out = new Float32Array(rows);
  for (let i = 0, k = 0; i < rows; i++) {
    let a = bias[i];
    for (let j = 0; j < cols; j++) a += x[j] * w[k++];
    out[i] = activation ? activation(a) : a;
  }
  return out;
}

// The main output projection stays in its 503,040-byte ASCII representation.
// Accumulate all ten output scores directly, including the sign convention.
export function project(x, codes, n) {
  if (codes.length !== Math.ceil(n / 10) * x.length) throw new Error('Invalid readout');
  const out = new Float64Array(Math.ceil(n / 10) * 10);
  for (let i = 0, p = 0; i < n; i += 10) {
    // Keep the ten partial sums in registers. Each score still sees all
    // products in the original order, including the padding in the last group.
    let s0 = 0,
      s1 = 0,
      s2 = 0,
      s3 = 0,
      s4 = 0,
      s5 = 0,
      s6 = 0,
      s7 = 0,
      s8 = 0,
      s9 = 0;
    for (let j = 0; j < x.length; j++) {
      const start = codes[p++] * 10,
        value = x[j];
      s0 -= value * table[start + 0];
      s1 -= value * table[start + 1];
      s2 -= value * table[start + 2];
      s3 -= value * table[start + 3];
      s4 -= value * table[start + 4];
      s5 -= value * table[start + 5];
      s6 -= value * table[start + 6];
      s7 -= value * table[start + 7];
      s8 -= value * table[start + 8];
      s9 -= value * table[start + 9];
    }
    out[i + 0] = s0;
    out[i + 1] = s1;
    out[i + 2] = s2;
    out[i + 3] = s3;
    out[i + 4] = s4;
    out[i + 5] = s5;
    out[i + 6] = s6;
    out[i + 7] = s7;
    out[i + 8] = s8;
    out[i + 9] = s9;
  }
  return out.subarray(0, n);
}

// Restore the sparse trigram index. Group IDs can exceed 32 bits.
function unpackLanguage({ delta, ids, values, g }) {
  function integers(bytes) {
    const result = [];
    let value = 0,
      power = 1;
    for (const b of bytes) {
      value += (b & 127) * power;
      if (b < 128) {
        result.push(value);
        value = 0;
        power = 1;
      } else power *= 128;
    }
    if (power !== 1) throw new Error('Incomplete language index');
    return result;
  }
  const rows = integers(ids);
  let key = 0;
  const block = Float64Array.from(integers(delta), (v) => (key += v));
  if (block.length !== rows.length) throw new Error('Invalid language index');
  const amp = new Uint8Array(rows.length),
    q = new Uint8Array(rows.length * 8);
  for (let j = 0; j < rows.length; j++) {
    const offset = rows[j] * 9;
    amp[j] = values[offset];
    q.set(values.subarray(offset + 1, offset + 9), j * 8);
  }
  return { block, amp, q, g };
}
