import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { examples, original } from '../web/handwriting.js';
import { memoRows } from '../ocr/ink-memo.js';
import { files, singleFiles } from '../sdk/files.js';

test('real handwriting samples are complete and stay out of both SDKs', async () => {
  assert.equal(examples.length, 12);
  assert.equal(memoRows.flat().length, 26);
  const ids = new Set([...examples.map(([id]) => id), ...memoRows.flat()]);
  const onDisk = (await readdir('web/handwriting')).filter((file) => file.endsWith('.png'));
  assert.equal(ids.size, 36);
  assert.deepEqual(onDisk.sort(), [...ids].map((id) => id + '.png').sort());
  for (const id of ids) {
    const png = await readFile(new URL(original(id)));
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.equal(png.readUInt32BE(16), 105);
    assert.equal(png.readUInt32BE(20), 105);
  }
  assert.match(await readFile('web/handwriting/LICENSE.txt', 'utf8'), /2015 Brenden Lake/);
  assert.ok(![...files, ...singleFiles].some((p) => /web\/handwriting|ocr\/ink-memo/.test(p)));
});
