import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { assemble } from './files.js';
import { archive } from './archive.js';

const root = new URL('../', import.meta.url);
const entries = await assemble((path) => readFile(new URL(path, root)));
const folder = resolve(process.argv[2] || 'run');
await mkdir(folder, { recursive: true });
const zip = await archive(entries);
const output = resolve(folder, 'kana-ocr.zip');
await writeFile(output, new Uint8Array(await zip.arrayBuffer()));
console.log(output + ' (' + entries.length + ' files, ' + zip.size + ' bytes)');
