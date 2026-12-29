// KPC1 is a storage codec. It restores the original byte seeds and float bits
// before the regular signed-power reader sees them. The schema and all
// probability tables travel inside each file (no external model dictionary).
export const LOWER = 2 ** 23;
export const BITS = 15;

function invalid() {
  throw new Error('Invalid KPC model');
}

// Integer cumulative frequencies. Zero-probability symbols use no slots.
export function cdf(weights, bits = BITS) {
  const out = new Uint32Array(weights.length + 1);
  let total = 0,
    slots = 1 << bits;
  for (const w of weights)
    if (w) {
      total += w;
      slots--;
    }
  if (!total || slots < 0) invalid();
  let sum = 0,
    used = 0;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i]) {
      sum += weights[i];
      used++;
    }
    out[i + 1] = used + Math.floor((sum * slots) / total);
  }
  // A small inverse index for the common byte tables. At most a few
  // frequencies need checking after looking up the high ten bits.
  if (bits === BITS && weights.length === 256) {
    const index = new Uint8Array(1024);
    for (let n = 0, i = 0; n < index.length; n++) {
      while (out[i + 1] <= n * 32) i++;
      index[n] = i;
    }
    out.index = index;
  }
  return out;
}

// rANS with a byte stream and one bounded unsigned 32-bit state.
// Binary search keeps the lookup tables small even for a large dictionary.
function decoder(bytes) {
  if (bytes.length < 4) invalid();
  let pos = 4,
    state = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  return {
    next(dist, bits = BITS) {
      const slot = state & ((1 << bits) - 1);
      const mix = typeof dist === 'function';
      let lo = 0,
        hi = mix ? 256 : dist.length - 1;
      if (!mix && dist.index) {
        lo = dist.index[slot >>> 5];
        while (dist[lo + 1] <= slot) lo++;
      } else
        while (lo + 1 < hi) {
          const mid = (lo + hi) >>> 1;
          if ((mix ? dist(mid) : dist[mid]) <= slot) lo = mid;
          else hi = mid;
        }
      const start = mix ? dist(lo) : dist[lo],
        end = mix ? dist(lo + 1) : dist[lo + 1];
      state = (state >>> bits) * (end - start) + slot - start;
      while (state < LOWER) {
        if (pos === bytes.length) invalid();
        state = state * 256 + bytes[pos++];
      }
      return lo;
    },
    finish() {
      if (pos !== bytes.length || state !== LOWER) invalid();
    },
  };
}

// Start each 3x3 filter at its centre. Code the four edges relative to
// the centre, then each corner relative to both of its edges.
export const order = [4, 1, 3, 5, 7, 0, 2, 6, 8];
export const parent = [1, 4, 1, 4, -1, 4, 7, 4, 7];

const other = [3, 4, 5, 4, -1, 4, 3, 4, 5];
// Mix two spatial predictors for corners. On the second pass, also
// condition on the first pass at the same coordinate and its neighbours.
export function spatialCDF(a, j, k, stride, dist, near, pass) {
  if (!pass && parent[k] === other[k]) return near[a[j + parent[k]]];
  const left = near[a[j + parent[k]]],
    right = near[a[j + other[k]]];
  if (!pass) return (i) => (left[i] + right[i]) >>> 1;
  const center = dist[a[j - stride + k]];
  const u = near[a[j - stride + parent[k]]],
    v = near[a[j - stride + other[k]]];
  return (i) => (10 * center[i] + 2 * (u[i] + v[i]) + left[i] + right[i]) >>> 4;
}

let geometry;
export function similarity(table) {
  if (geometry) return geometry;
  // Quantize only the compression predictor. This also makes the bin
  // assignments portable across engines. The model uses the full table.
  const t = Int16Array.from(table, (x) => Math.round(x * 32));
  const dot = new Int16Array(65536);
  for (let a = 0; a < 256; a++)
    for (let b = 0; b < 256; b++) {
      let v = 0;
      for (let k = 0; k < 10; k++) v += t[10 * a + k] * t[10 * b + k];
      dot[256 * a + b] = v;
    }
  const spatial = new Uint8Array(65536),
    residual = new Uint8Array(65536);
  for (let a = 0; a < 256; a++)
    for (let b = 0; b < 256; b++) {
      const p = 256 * a + b;
      const norm = dot[257 * a] + dot[257 * b];
      spatial[p] = Math.min(31, Math.max(0, 16 + Math.floor((32 * dot[p]) / Math.max(1, norm))));
      // A residual comes from subtracting a nearest vector. A candidate that
      // points strongly towards a competing seed is less likely. Compute the
      // closest competitor's margin with a fixed 5/8 residual-to-gain ratio.
      let margin = -1000000;
      for (let j = 0; j < 256; j++) {
        if (j === a) continue;
        const score = 8 * dot[256 * a + j] + 5 * dot[256 * b + j] - 4 * dot[257 * j];
        if (score > margin) margin = score;
      }
      margin -= 4 * dot[257 * a] + 5 * dot[p];
      const u = Math.max(0, Math.min(15, 8 + (dot[p] >> 8)));
      const v = Math.max(0, Math.min(15, 8 + (margin >> 10)));
      residual[p] = u * 16 + v;
    }
  geometry = { spatial, residual };
  return geometry;
}

export function conditional(base, weights, bins) {
  const rows = [],
    temp = new Uint32Array(256);
  for (let a = 0; a < 256; a++) {
    for (let b = 0; b < 256; b++) temp[b] = base[b] * weights[bins[256 * a + b]];
    rows.push(cdf(temp));
  }
  return rows;
}

function neural(meta, take, ans, table) {
  const out = Object.create(null);
  const palettes = meta.indexed ? take(64 * 12) : null;
  const { spatial, residual } = similarity(table);
  const distributions = meta.tables.map((kind) => {
    const base = take(256);
    if (kind === 'spatial') return conditional(base, take(32), spatial);
    if (kind === 'residual') return conditional(base, take(256), residual);
    return cdf(base);
  });
  for (const [key, len, parts] of meta.arrays) {
    if (!parts) {
      const raw = take(len * 4);
      if (meta.planes) {
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw[(i % 4) * len + (i >>> 2)];
        out[key] = new Float32Array(bytes.buffer);
      } else out[key] = new Float32Array(new Uint8Array(raw).buffer);
      continue;
    }
    const a = (out[key] = new Uint8Array(len));
    const stride = len / parts.length;
    if (!Number.isInteger(stride)) invalid();
    for (let i = 0; i < parts.length; i++) {
      const [first, second] = parts[i],
        dist = distributions[first],
        end = (i + 1) * stride;
      let j = i * stride;
      if (second != null) {
        if (stride % 9) invalid();
        const near = distributions[second];
        for (; j < end; j += 9) {
          a[j + 4] = ans.next(i ? dist[a[j - stride + 4]] : dist);
          for (let n = 1; n < 9; n++) {
            const k = order[n];
            a[j + k] = ans.next(spatialCDF(a, j, k, stride, dist, near, i));
          }
        }
      } else if (meta.tables[first] === 'residual') {
        for (; j < end; j++) a[j] = ans.next(dist[a[j - stride]]);
      } else {
        for (; j < end; j++) a[j] = ans.next(dist);
      }
    }
  }
  if (palettes) {
    // Restore the printable seeds before the signed 64-bit power lookup.
    const a = out.readout;
    if (a?.length !== 655 * 768 || palettes.some((v) => v < 32 || v > 126)) invalid();
    for (let j = 0; j < 635 * 768; j++) {
      if (a[j] >= 12) invalid();
      a[j] = palettes[(j % 64) * 12 + a[j]];
    }
  }
  return out;
}

export async function unpack(bytes, table) {
  if (bytes.length < 12 || bytes[0] !== 75 || bytes[1] !== 80 || bytes[2] !== 67 || bytes[3] !== 49)
    invalid();
  const split = 8 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true);
  if (split + 4 > bytes.length) invalid();
  const stream = new Blob([bytes.subarray(8, split)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  let pos = 0;
  function take(n) {
    const start = pos;
    pos += n;
    if (!Number.isSafeInteger(n) || n < 0 || pos > data.length) invalid();
    return data.subarray(start, pos);
  }
  function byte() {
    if (pos >= data.length) invalid();
    return data[pos++];
  }
  const length = new DataView(data.buffer).getUint32(0, true);
  pos = 4;
  const meta = JSON.parse(new TextDecoder().decode(take(length)));
  const ans = decoder(bytes.subarray(split));
  const out = meta.words ? language(meta, take, byte, ans) : neural(meta, take, ans, table);
  if (pos !== data.length) invalid();
  ans.finish();
  return out;
}
// Same vocabulary layout as textfit.py. Each bigram AB predicts the
// possible continuations of a trigram XAB, ordered by stored amplitude.
const V = 6560,
  G = Math.ceil(V / 10);
export const layout = { V, G, base: V * V * G };
export function continuations(block, amp) {
  const lists = Array.from({ length: V }, () => []);
  for (let i = 0; i < block.length; i++) {
    const id = block[i] - layout.base;
    const prefix = Math.floor(id / G);
    if (prefix < V) lists[prefix].push(i);
  }
  return lists.map((row) => row.sort((i, j) => amp[j] - amp[i] || i - j).map((i) => block[i] % G));
}

function language({ words, blocks, split, prefixes, alphabets }, take, readByte, ans) {
  const g = new Float32Array(new Uint8Array(take(32)).buffer);
  const skip = take(words),
    rows = new Uint8Array(words * 9);
  for (let k = 0; k < 9; k++)
    for (let i = 0; i < words; i++) {
      const offset = 9 * i + k;
      if (skip[i] > 8 || (!i && skip[i])) invalid();
      rows[offset] = k < skip[i] ? rows[offset - 9] : readByte();
    }
  function number() {
    let n = 0,
      factor = 1,
      byte;
    do {
      byte = readByte();
      n += (byte & 127) * factor;
      factor *= 128;
    } while (byte >= 128);
    return n;
  }
  const idDist = cdf(
    Uint32Array.from({ length: words }, () => number() + 1),
    19,
  );
  const block = new Float64Array(blocks),
    amp = new Uint8Array(blocks),
    q = new Uint8Array(8 * blocks);
  for (let i = 0; i < blocks; i++) {
    const start = 9 * ans.next(idDist, 19);
    amp[i] = rows[start + 8];
    for (let j = 0; j < 8; j++) q[8 * i + j] = rows[start + j];
  }
  // Block numbers exceed uint32, so keep them in exact double integers.
  const { V, G, base } = layout;
  let last = base;
  for (let i = split; i < blocks; i++) block[i] = last += number();
  const bi = block.subarray(split);
  const lists = continuations(bi, amp.subarray(split));
  const [p, size, gap] = alphabets.map((n) => cdf(Uint32Array.from({ length: n }, number), 19));
  let key = 0;
  const keys = Uint32Array.from({ length: prefixes }, () => (key += ans.next(p, 19)));
  const sizes = Uint32Array.from({ length: prefixes }, () => ans.next(size, 19));
  let pos = 0;
  for (let j = 0; j < prefixes; j++) {
    const x = bi[Math.floor(keys[j] / 10)] - base;
    const a = Math.floor(x / G),
      b = (x % G) * 10 + (keys[j] % 10);
    let rank = 0;
    const start = pos;
    for (let k = 0; k < sizes[j]; k++) {
      rank += ans.next(gap, 19);
      const group = lists[b]?.[rank];
      if (group === undefined) invalid();
      block[pos++] = (a * V + b) * G + group;
    }
    block.subarray(start, pos).sort();
  }
  if (pos !== split) invalid();
  return { block, amp, q, g };
}
