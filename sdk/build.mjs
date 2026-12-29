import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { assemble } from './files.js';
import { archive } from './archive.js';

const root = new URL('../', import.meta.url);
const folder = resolve(process.argv[2] || 'run');
await mkdir(folder, { recursive: true });
for (const single of [false, true]) {
  const entries = await assemble((path) => readFile(new URL(path, root)), single);
  const zip = await archive(entries);
  if (single && zip.size >= 1000000) throw new Error('Single SDK exceeded 1 MB');
  const output = resolve(folder, single ? 'kana-single.zip' : 'kana-ocr.zip');
  await writeFile(output, new Uint8Array(await zip.arrayBuffer()));
  console.log(output + ' (' + entries.length + ' files, ' + zip.size + ' bytes)');
}
