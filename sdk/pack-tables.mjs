// Build-time inverse of sdk/hand/restore-tables.js.
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { restoreWords, restorePhrases } from './hand/restore-tables.js';

function packed(raw, restore, ...columns) {
  const header = Buffer.alloc(4 * columns.length);
  columns.forEach((v, i) => header.writeUInt32LE(v.length, 4 * i));
  const encoded = Buffer.concat([header, ...columns.map((a) => Buffer.from(a))]);
  const zipped = gzipSync(encoded, { level: 9 });
  assert(raw.equals(restore(gunzipSync(zipped))), 'Table did not round-trip');
  return zipped;
}

export function packWords(raw) {
  const tags = [],
    ranks = [],
    ids = [];
  const freq = new Map();
  for (let at = 0; at < raw.length;) {
    const tag = raw[at++];
    tags.push(tag);
    ranks.push(raw[at++]);
    for (let n = tag & 15; n; n--) {
      const id = raw.readUInt16LE(at);
      at += 2;
      ids.push(id);
      freq.set(id, (freq.get(id) || 0) + 1);
    }
  }
  const keys = [...freq.keys()].sort((a, b) => freq.get(b) - freq.get(a)).slice(0, 224);
  const table = new Map(keys.map((k, i) => [k, i]));
  const common = keys.flatMap((k) => [k & 255, k >>> 8]),
    lead = [],
    trail = [];
  for (const id of ids) {
    if (table.has(id)) lead.push(table.get(id));
    else {
      assert(id < 8192);
      lead.push(224 + (id >>> 8));
      trail.push(id & 255);
    }
  }
  return packed(raw, restoreWords, common, tags, ranks, lead, trail);
}

export function packPhrases(raw) {
  assert.equal(raw.toString('ascii', 0, 4), 'NGM1');
  const degrees = [],
    counts = [],
    ranks = [];
  let at = 4;
  function read() {
    let n = 0;
    for (let s = 0; s < 28; s += 7) {
      assert(at < raw.length);
      const b = raw[at++];
      n |= (b & 127) << s;
      if (b < 128) return n;
    }
    throw Error('Bad language model');
  }
  function write(a, n) {
    while (n >= 128) {
      a.push(128 | (n & 127));
      n >>>= 7;
    }
    a.push(n);
  }
  let offsets,
    letters,
    suffix = [0];
  for (let depth = 0; depth < 6; depth++) {
    const next = [],
      symbols = [],
      starts = [0];
    for (const parent of suffix) {
      const n = read();
      write(degrees, n);
      let arc = depth ? offsets[parent] : 0;
      let code = 0;
      for (let i = 0; i < n; i++) {
        const delta = read();
        code += delta;
        if (depth) {
          const from = arc;
          while (arc < offsets[parent + 1] && letters[arc] < code) arc++;
          assert(arc < offsets[parent + 1] && letters[arc] === code, 'Missing n-gram suffix');
          write(ranks, arc - from);
          next.push(arc++);
        } else {
          write(ranks, delta);
          next.push(0);
        }
        symbols.push(code);
        write(counts, read());
      }
      starts.push(symbols.length);
    }
    offsets = starts;
    letters = symbols;
    suffix = next;
  }
  assert.equal(at, raw.length);
  return packed(raw, restorePhrases, degrees, counts, ranks);
}
