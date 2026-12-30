// Extract the exact channel scales and offsets from the unmodified SDK.
import { openSingle } from '../../web/models.js';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const out = 'cache/adapt/';
await mkdir(out, { recursive: true });
const { load } = await openSingle(readFile);
for (const name of ['fold5', 'hi_5']) {
  const tensors = Object.entries(await load(name)).map(([k, x]) => [k, Array.from(x)]);
  await writeFile(out + name + '.json', JSON.stringify(Object.fromEntries(tensors)));
}
