import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { assemble } from './files.js';
import { assembleHand } from './hand-files.js';
import { archive } from './archive.js';

const root = new URL('../', import.meta.url);
const folder = resolve(process.argv[2] || 'run');
await mkdir(folder, { recursive: true });
const read = (path) => readFile(new URL(path, root));
for (const [name, build, limit] of [
  ['kana-ocr.zip', () => assemble(read), Infinity],
  ['kana-single.zip', () => assemble(read, true), 999999],
  ['kana-power-hand.zip', () => assembleHand(read), 9_000_000],
]) {
  const entries = await build();
  const zip = await archive(entries);
  if (zip.size > limit) throw new Error(name + ' exceeded ' + limit + ' bytes');
  const output = resolve(folder, name);
  await writeFile(output, new Uint8Array(await zip.arrayBuffer()));
  console.log(output + ' (' + entries.length + ' files, ' + zip.size + ' bytes)');
}
