// ZIP method 0 (stored). The model arrays are already compressed.
// The archive uses a fixed date, UTF-8 paths and the same bytes on Node and Web.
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
export function archive(entries) {
  const local = [],
    index = [];
  let offset = 0,
    indexSize = 0;
  for (const [path, bytes] of entries) {
    const name = new TextEncoder().encode(path);
    const header = record(30, 0x04034b50);
    header.setUint16(4, 20, true);
    header.setUint16(6, 0x0800, true);
    header.setUint16(12, 33, true); // 1980-01-01
    header.setUint32(14, checksum(bytes), true);
    header.setUint32(18, bytes.length, true);
    header.setUint32(22, bytes.length, true);
    header.setUint16(26, name.length, true);
    local.push(header, name, bytes);
    const entry = record(46, 0x02014b50);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer, 6, 26).set(new Uint8Array(header.buffer, 4));
    entry.setUint32(42, offset, true);
    index.push(entry, name);
    offset += 30 + name.length + bytes.length;
    indexSize += 46 + name.length;
  }
  const end = record(22, 0x06054b50);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, indexSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...local, ...index, end], { type: 'application/zip' });
}
