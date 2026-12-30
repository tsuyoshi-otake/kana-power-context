import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { archive } from './archive.js';
import { assembleUnified } from './unified-files.js';

const root = new URL('../', import.meta.url);
const files = await assembleUnified((p) => readFile(new URL(p, root)));
const total = files.reduce((n, [, data]) => n + data.length, 0);
const data = Buffer.from(await (await archive(files)).arrayBuffer());
if (data.length > 9000000) throw Error('Unified ZIP exceeds 9 MB');
const folder = resolve(process.argv[2] ?? 'run');
await mkdir(folder, { recursive: true });
await writeFile(resolve(folder, 'kana-unified.zip'), data);
console.log(JSON.stringify({ files: files.length, total, zip: data.length,
  sha256: createHash('sha256').update(data).digest('hex') }));
