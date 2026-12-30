// Losslessly pack the browser arrays exported by slim.py.
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { openNPZ, table } from '../web/models.js';
import {
  spatialCDF,
  layout,
  continuations,
  BITS,
  LOWER,
  cdf,
  conditional,
  similarity,
  order,
  parent,
  unpack,
} from '../web/packed.js';

function encoder() {
  const bytes = [];
  let state = LOWER;
  return {
    put(dist, value, bits = BITS) {
      const mix = typeof dist === 'function';
      const start = mix ? dist(value) : dist[value],
        freq = (mix ? dist(value + 1) : dist[value + 1]) - start;
      if (!freq) throw new Error('Missing symbol ' + value);
      while (state >= (LOWER >>> bits) * 256 * freq) {
        bytes.push(state & 255);
        state >>>= 8;
      }
      state = Math.floor(state / freq) * (1 << bits) + (state % freq) + start;
    },
    finish() {
      const lead = Buffer.alloc(4);
      lead.writeUInt32LE(state);
      return Buffer.concat([lead, Buffer.from(bytes.reverse())]);
    },
  };
}

function scaled(values, levels) {
  const peak = Math.max(...values);
  return Uint8Array.from(values, (x) => (x ? Math.max(1, Math.round((levels * x) / peak)) : 0));
}

// Estimate how often two codes occur together relative to independent
// sampling. Only 32 spatial bins and 256 residual bins are needed, even
// though there are 65,536 ordered pairs. Fit the marginal at the same time.
function fit(pairs, bins, size, levels) {
  const left = new Float64Array(256),
    right = new Float64Array(256);
  const observed = new Float64Array(size);
  for (let i = 0; i < 65536; i++) {
    left[i >>> 8] += pairs[i];
    right[i & 255] += pairs[i];
    observed[bins[i]] += pairs[i];
  }
  const base = right.slice(),
    ratio = new Float64Array(size).fill(1);
  for (let n = 0; n < 6; n++) {
    const predicted = new Float64Array(size),
      counts = new Float64Array(256);
    for (let i = 0; i < 65536; i += 256) {
      let sum = 0;
      for (let j = 0; j < 256; j++) sum += base[j] * ratio[bins[i + j]];
      for (let j = 0; j < 256; j++) {
        const k = bins[i + j],
          p = (left[i >>> 8] * base[j] * ratio[k]) / sum;
        predicted[k] += p;
        counts[j] += p;
      }
    }
    for (let k = 0; k < size; k++) ratio[k] *= (observed[k] + 3) / (predicted[k] + 3);
    for (let j = 0; j < 256; j++) base[j] *= (right[j] + 3) / (counts[j] + 3);
  }
  return [scaled(base, levels), scaled(ratio, levels)];
}

// In single-v2 the first 635 groups repeat a palette every 64 features.
// Encode by local frequency rank so all 64 sets can use one distribution.
// The unrestricted tail retains ordinary literal codes.
function indexReadout(readout, extra) {
  assert.equal(readout.length, 655 * 768);
  const limit = 635 * 768;
  const codes = readout.slice();
  const palettes = new Uint8Array(64 * 12);
  for (let col = 0; col < 64; col++) {
    const count = new Uint32Array(128);
    for (let j = col; j < limit; j += 64) {
      assert.ok(readout[j] >= 32 && readout[j] <= 126);
      count[readout[j]]++;
    }
    const symbols = Array.from(count.keys())
      .filter((i) => count[i])
      .sort((a, b) => count[b] - count[a] || a - b);
    assert.equal(symbols.length, 12, 'Rebuild the single-v2 readout with make single');
    palettes.set(symbols, col * 12);
    const rank = new Uint8Array(128);
    symbols.forEach((symbol, i) => {
      rank[symbol] = i;
    });
    for (let j = col; j < limit; j += 64) codes[j] = rank[readout[j]];
  }
  extra.push(palettes);
  return codes;
}

function neural(model, extra, ans, single, compactTables) {
  const indexed = single && model.readout && indexReadout(model.readout, extra);
  if (indexed) model = { ...model, readout: indexed };
  // Quantize only the probability tables. Small models benefit from
  // lower precision because their headers take a larger share of the file.
  const compactFloats = compactTables === 'floats';
  if (compactFloats) assert(!Object.keys(model).some((k) => k.startsWith('$')));
  const levels = !compactTables ? 255 : indexed ? 40 : model['10q'] ? 14 : 8;
  const literalLevels = compactFloats ? (indexed ? 32 : 8) : levels;
  const pairLevels = compactFloats ? (indexed ? 35 : model['10q'] ? 16 : 11) : levels;
  const tables = [],
    arrays = [],
    tasks = [],
    lookup = new Map(),
    stats = [],
    precision = [];
  function group(name, kind = 'literal', resolution = literalLevels) {
    if (!lookup.has(name)) {
      lookup.set(name, tables.length);
      tables.push(kind);
      precision.push(resolution);
      stats.push(new Uint32Array(kind === 'literal' ? 256 : 65536));
    }
    return lookup.get(name);
  }
  // Only the optional SDK uses this layout. The eleven low float bits
  // must be zero. The next ten are stored verbatim. A byte carries the
  // sign, five rebased exponent bits and the two high mantissa bits.
  // The decoder restores each eligible array by its '$' key prefix.
  const bits = [];
  let tail = 0,
    count = 0;
  function literal(key, a, name) {
    const first = group(name, 'literal', name === 'uniform' ? 0 : 255);
    for (const b of a) stats[first][b]++;
    arrays.push([key, a.length, [[first]]]);
    tasks.push({ a, start: 0, end: a.length, first });
  }
  for (const [key, a] of Object.entries(model).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (a instanceof Float32Array) {
      const words = new Uint32Array(a.buffer, a.byteOffset, a.length);
      if (
        compactFloats &&
        words.length &&
        words.every((w) => !(w & 2047) && ((w >>> 23) & 255) >= 112 && ((w >>> 23) & 255) < 144)
      ) {
        const symbols = Uint8Array.from(
          words,
          (w) => ((w >>> 24) & 128) | (((w >>> 21) & 1023) - 448),
        );
        const kind = /b$|\.bias$/.test(key)
          ? 'bias'
          : /^b\d+_0/.test(key)
            ? 'scale-dc'
            : /^b\d+_/.test(key)
              ? 'scale-ac'
              : 'scale';
        literal('$' + key, symbols, kind);
        for (const word of words) {
          tail |= ((word >>> 11) & 1023) << count;
          count += 10;
          while (count >= 8) {
            bits.push(tail & 255);
            tail >>>= 8;
            count -= 8;
          }
        }
      } else arrays.push([key, a.length]);
      continue;
    }
    assert.ok(a instanceof Uint8Array);
    if (compactFloats && key === 'response') {
      literal(key, a, 'response');
      continue;
    }
    const gains = model[key.replace(/(\.seed|q)$/, (m) => (m === 'q' ? 'g' : '.gain'))];
    const ascii = ['readout', 'seed', 'q', 'offset'].includes(key);
    // Separate literal distributions for the small Kanji palette and
    // the unrestricted final groups. Each part still decodes to ASCII.
    const split = single && key === 'readout';
    const banks = split ? 655 : ascii ? 1 : gains.length,
      stride = a.length / banks;
    const conv = key.startsWith('features.') || (/^[123456]q$/.test(key) && model.seed);
    // DCT AC bands favour different seeds than DC and dense weights.
    // Pool the sparse convolution centres with the latter for single-v2.
    const band = compactTables && /^b\d+_[1-9]q$/.test(key) ? '-ac' : '';
    const parts = [];
    arrays.push([key, a.length, parts]);
    for (let part = 0; part < banks; part++) {
      const i = split ? 0 : part;
      const first =
        (split && part >= 635) || key === 'offset'
          ? group('tail')
          : i > 0
            ? group('detail' + band, 'residual')
            : group(ascii ? 'ascii' : conv && !compactTables ? 'center' : 'dense' + band);
      const second = conv && (!i || (i === 1 && !model.seed)) ? group('near', 'spatial') : null;
      const start = part * stride,
        end = start + stride;
      if (second != null && !i) {
        assert.equal(stride % 9, 0);
        for (let j = start; j < end; j += 9) {
          stats[first][a[j + 4]]++;
          for (let k = 0; k < 9; k++)
            if (k !== 4) stats[second][256 * a[j + parent[k]] + a[j + k]]++;
        }
      } else {
        for (let j = start; j < end; j++) stats[first][(i ? 256 * a[j - stride] : 0) + a[j]]++;
      }
      parts.push(second == null ? [first] : [first, second]);
      tasks.push({ a, start, end, first, second, i });
    }
  }
  if (count) bits.push(tail);
  if (bits.length) literal('$', Uint8Array.from(bits), 'uniform');
  const geo = similarity(table);
  const distributions = stats.map((counts, i) => {
    const kind = tables[i];
    if (kind === 'literal') {
      const w = precision[i] ? scaled(counts, precision[i]) : new Uint8Array(256).fill(1);
      extra.push(w);
      return cdf(w);
    }
    const [base, weights] = fit(counts, geo[kind], kind === 'spatial' ? 32 : 256, pairLevels);
    extra.push(base, weights);
    return conditional(base, weights, geo[kind]);
  });
  for (const [key, , parts] of arrays)
    if (!parts) {
      const a = model[key];
      const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
      // Same-sign exponents and zero mantissa bytes compress better by plane.
      if (single) {
        const planes = new Uint8Array(bytes.length);
        for (let j = 0; j < bytes.length; j++) planes[(j % 4) * a.length + (j >>> 2)] = bytes[j];
        extra.push(planes);
      } else extra.push(bytes);
    }
  for (const { a, start, end, first, second, i } of tasks.reverse()) {
    const dist = distributions[first];
    if (second != null) {
      const near = distributions[second];
      for (let j = end - 9; j >= start; j -= 9) {
        for (let n = 8; n > 0; n--) {
          const k = order[n];
          ans.put(spatialCDF(a, j, k, end - start, dist, near, i), a[j + k]);
        }
        ans.put(i ? dist[a[j - (end - start) + 4]] : dist, a[j + 4]);
      }
    } else if (tables[first] === 'residual') {
      for (let j = end - 1; j >= start; j--) ans.put(dist[a[j - (end - start)]], a[j]);
    } else {
      for (let j = end - 1; j >= start; j--) ans.put(dist, a[j]);
    }
  }
  return single
    ? { arrays, tables, planes: true, indexed: indexed ? true : undefined }
    : { arrays, tables };
}

export function pack(model, single = false, compactTables = false) {
  const extra = [],
    ans = encoder();
  const meta = model.block
    ? language(model, extra, ans)
    : neural(model, extra, ans, single, single && compactTables);
  const schema = Buffer.from(JSON.stringify(meta)),
    n = Buffer.alloc(4);
  n.writeUInt32LE(schema.length);
  const header = deflateRawSync(
    Buffer.concat([n, schema, ...extra]),
    single && compactTables === 'floats' ? { level: 9, memLevel: 3 } : { level: 9 },
  );
  const prefix = Buffer.from('KPC1....');
  prefix.writeUInt32LE(header.length, 4);
  return Buffer.concat([prefix, header, ans.finish()]);
}

// Reorder the sparse dictionary by the eight seed bytes, then amplitude.
// Common prefixes are stored once. The row IDs carry all the permutations.
function language({ block, q, g, amp }, extra, ans) {
  const indices = Array.from(block.keys());
  const compare = (i, j) => {
    for (let k = 0; k < 8; k++) {
      const d = q[8 * i + k] - q[8 * j + k];
      if (d) return d;
    }
    return amp[i] - amp[j];
  };
  indices.sort(compare);
  const skip = [],
    cols = Array.from({ length: 9 }, () => []);
  const ids = new Uint32Array(block.length);
  let prev = -1;
  for (const i of indices) {
    if (prev < 0 || compare(prev, i)) {
      let j = 0;
      if (prev >= 0) while (j < 8 && q[8 * prev + j] === q[8 * i + j]) j++;
      skip.push(j);
      for (; j < 8; j++) cols[j].push(q[8 * i + j]);
      cols[8].push(amp[i]);
      prev = i;
    }
    ids[i] = skip.length - 1;
  }
  extra.push(new Uint8Array(g.buffer, g.byteOffset, g.byteLength), Uint8Array.from(skip));
  for (const column of cols) extra.push(Uint8Array.from(column));
  const frequencies = new Uint32Array(skip.length);
  for (const id of ids) frequencies[id]++;
  // All dictionary entries occur, so store count - 1.
  function varints(values) {
    const bytes = [];
    for (let value of values) {
      while (value >= 128) {
        bytes.push(128 + (value % 128));
        value = Math.floor(value / 128);
      }
      bytes.push(value);
    }
    extra.push(Uint8Array.from(bytes));
  }
  varints(frequencies.map((n) => n - 1));
  const idDist = cdf(frequencies, 19);
  // Every retained trigram ABC has a retained bigram AB and a BC block.
  // Refer to both using the lower-order table. Only the order on disk
  // changes. The resulting array is still in the original block order.
  const { V, G, base } = layout;
  const split = block.findIndex((x) => x >= base);
  const bi = block.subarray(split);
  const index = new Map(Array.from(bi, (x, i) => [x - base, i]));
  const lists = continuations(bi, amp.subarray(split));
  const prefixes = [],
    sizes = [],
    gaps = [];
  let prevPrefix = 0;
  for (let i = 0; i < split;) {
    const prefix = Math.floor(block[i] / G),
      a = Math.floor(prefix / V),
      b = prefix % V;
    const key = index.get(a * G + Math.floor(b / 10)) * 10 + (b % 10);
    assert.ok(Number.isSafeInteger(key) && key >= prevPrefix, 'missing AB');
    prefixes.push(key - prevPrefix);
    prevPrefix = key;
    const ranks = [];
    while (i < split && Math.floor(block[i] / G) === prefix) {
      const rank = lists[b].indexOf(block[i++] % G);
      assert.ok(rank >= 0, 'missing BC');
      ranks.push(rank);
    }
    sizes.push(ranks.length);
    let last = 0;
    for (const n of ranks.sort((u, v) => u - v)) {
      gaps.push(n - last);
      last = n;
    }
  }
  varints(bi.map((v, i) => v - (i ? bi[i - 1] : base)));
  const streams = [prefixes, sizes, gaps].map((seq) => {
    const counts = new Uint32Array(seq.reduce((max, n) => Math.max(max, n), 0) + 1);
    for (const v of seq) counts[v]++;
    varints(counts);
    return { seq, dist: cdf(counts, 19) };
  });
  for (let s = streams.length - 1; s >= 0; s--) {
    const { seq, dist } = streams[s];
    for (let i = seq.length - 1; i >= 0; i--) ans.put(dist, seq[i], 19);
  }
  for (let i = ids.length - 1; i >= 0; i--) ans.put(idDist, ids[i], 19);
  return {
    words: skip.length,
    blocks: block.length,
    split,
    prefixes: prefixes.length,
    alphabets: streams.map(({ dist }) => dist.length - 1),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const single = process.argv[2] === '--single';
  const source = single ? 'cache/single/' : 'cache/slim/';
  const dest = single ? 'models/packed/single/' : 'models/packed/';
  const { load } = await openNPZ(
    (p) =>
      readFile(
        p === 'web/compact.json' ? source + 'manifest.json' : p.replace('models/compact/', source),
      ),
    true,
  );
  const manifest = { profile: single ? 'single-v2' : 'dct-v1' };
  const names = ['power_ascii', 'fold5', 'hi_5'];
  if (single) {
    const labels = JSON.parse(await readFile('data/KanjiDNN_v4_classes.json', 'utf8'));
    assert.equal(labels.pop(), 'REJECT');
    assert.equal(labels.length, 6540);
    // Strictly ascending runs of Unicode scalars. Start a new run at a
    // decrease or a long jump. Most differences fit in a single byte.
    const runs = [];
    let last = 0;
    for (const label of labels) {
      const code = label.codePointAt(0);
      if (!last || code <= last || code - last > 255) runs.push([code, []]);
      else runs.at(-1)[1].push(code - last);
      last = code;
    }
    manifest.runs = runs.map(([base, bytes]) => [base, Buffer.from(bytes).toString('base64')]);
  } else names.push('cloze', 'long', 'language');
  await mkdir(dest, { recursive: true });
  for (const name of names) {
    const src = await load(name);
    const bytes = pack(src, single);
    const restored = await unpack(bytes, table);
    assert.deepEqual(Object.keys(src).sort(), Object.keys(restored).sort());
    for (const key of Object.keys(src)) {
      assert.equal(src[key].constructor.name, restored[key].constructor.name);
      assert.ok(
        Buffer.from(src[key].buffer, src[key].byteOffset, src[key].byteLength).equals(
          Buffer.from(restored[key].buffer, restored[key].byteOffset, restored[key].byteLength),
        ),
        name + '/' + key,
      );
    }
    console.log(name, bytes.length, 'bytes', Object.keys(src).length, 'arrays verified');
    manifest[name] = { sha256: createHash('sha256').update(bytes).digest('hex') };
    await writeFile(dest + name + '.kpc', bytes);
  }
  await writeFile(
    single ? 'web/single.json' : 'web/packed.json',
    JSON.stringify(manifest, null, 2) + '\n',
  );
}
