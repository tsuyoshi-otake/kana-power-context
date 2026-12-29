// The model streams are already compressed. Deflate source, labels and
// documentation. ZIP metadata uses the same fixed date and UTF-8 paths on
// Node and Web. Different deflaters may produce different archive hashes.
const table = Uint32Array.from({ length: 256 }, (_, x) => {
  for (let i = 0; i < 8; i++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0);
  return x;
});
function checksum(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
  return ~crc;
}
function record(size, signature) {
  const view = new DataView(new ArrayBuffer(size));
  view.setUint32(0, signature, true);
  return view;
}
async function compress(path, bytes) {
  if (path.endsWith('.kpc') || bytes.length < 64) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const packed = new Uint8Array(await new Response(stream).arrayBuffer());
  return packed.length < bytes.length ? packed : bytes;
}

export async function archive(entries) {
  const local = [],
    index = [];
  let offset = 0,
    indexSize = 0;
  for (const [path, bytes] of entries) {
    const name = new TextEncoder().encode(path);
    const payload = await compress(path, bytes);
    const header = record(30, 0x04034b50);
    header.setUint16(4, 20, true);
    header.setUint16(6, 0x0800, true);
    header.setUint16(8, payload === bytes ? 0 : 8, true);
    header.setUint16(12, 33, true); // 1980-01-01
    header.setUint32(14, checksum(bytes), true);
    header.setUint32(18, payload.length, true);
    header.setUint32(22, bytes.length, true);
    header.setUint16(26, name.length, true);
    local.push(header, name, payload);
    const entry = record(46, 0x02014b50);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer, 6, 26).set(new Uint8Array(header.buffer, 4));
    entry.setUint32(42, offset, true);
    index.push(entry, name);
    offset += 30 + name.length + payload.length;
    indexSize += 46 + name.length;
  }
  const end = record(22, 0x06054b50);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, indexSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...local, ...index, end], { type: 'application/zip' });
}
