// Both tables are fully reversible byte transforms applied before gzip.
// They run after the browser's DecompressionStream and before the OCR parsers.
function check(ok) {
  if (!ok) throw Error('Invalid compressed dictionary');
}
function columns(bytes, count) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = count * 4;
  const parts = [];
  for (let i = 0; i < count; i++) {
    const end = at + view.getUint32(i * 4, true);
    check(end <= bytes.length);
    parts.push(bytes.subarray(at, end));
    at = end;
  }
  check(at === bytes.length);
  return parts;
}
export function restoreWords(bytes) {
  const [common, tags, ranks, lead, trail] = columns(bytes, 5);
  check(common.length === 448 && tags.length === ranks.length);
  const out = new Uint8Array(2 * (tags.length + lead.length));
  let p = 0,
    hi = 0,
    lo = 0;
  for (let i = 0; i < tags.length; i++) {
    out[p++] = tags[i];
    out[p++] = ranks[i];
    for (let j = 0; j < (tags[i] & 15); j++) {
      const id = lead[hi++];
      if (id < 224) {
        out[p++] = common[id * 2];
        out[p++] = common[id * 2 + 1];
      } else {
        out[p++] = trail[lo++];
        out[p++] = id - 224;
      }
    }
  }
  check(hi === lead.length && lo === trail.length && p === out.length);
  return out;
}
function stream(data) {
  let at = 0;
  return {
    read() {
      let n = 0;
      for (let s = 0; s < 28; s += 7) {
        check(at < data.length);
        const a = data[at++];
        n |= (a & 127) << s;
        if (a < 128) return n;
      }
      check(false);
    },
    end() {
      check(at === data.length);
    },
  };
}
export function restorePhrases(bytes) {
  const [degrees, counts, ranks] = columns(bytes, 3).map(stream);
  const out = [78, 71, 77, 49]; // NGM1
  function write(n) {
    while (n >= 128) {
      out.push(128 | (n & 127));
      n >>>= 7;
    }
    out.push(n);
  }
  // Previous-depth arcs have the same order as current-depth nodes.
  // A node's possible next letters are a subset of its suffix's next letters.
  let offsets,
    letters,
    suffix = [0];
  for (let depth = 0; depth < 6; depth++) {
    const next = [],
      symbols = [],
      starts = [0];
    for (const parent of suffix) {
      const n = degrees.read();
      write(n);
      let arc = depth ? offsets[parent] : 0;
      let last = 0;
      for (let i = 0; i < n; i++) {
        const rank = ranks.read();
        let code;
        if (depth) {
          arc += rank;
          check(arc < offsets[parent + 1]);
          code = letters[arc];
          next.push(arc++);
        } else {
          code = last + rank;
          next.push(0);
        }
        check(code >= last && code <= 65535);
        write(code - last);
        write(counts.read());
        last = code;
        symbols.push(code);
      }
      starts.push(symbols.length);
    }
    suffix = next;
    offsets = starts;
    letters = symbols;
  }
  for (const s of [degrees, counts, ranks]) s.end();
  return Uint8Array.from(out);
}
export async function inflateModel(path, bytes, phrasesPath) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());
  if (path === 'models/packed/lexicon.bin') return restoreWords(raw);
  if (path === phrasesPath) return restorePhrases(raw);
  return raw;
}
