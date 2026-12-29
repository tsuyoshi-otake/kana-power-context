import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const dir = new URL('.', import.meta.url);

// Development pages plus the midpoint of each of 32 equal-width intervals
// of the remaining page indices. No accuracy-based inclusion criterion.
export async function validationIds() {
  const ids = JSON.parse(await readFile(new URL('subset.json', dir), 'utf8'));
  const rest = Array.from({ length: 1065 }, (_, i) => i).filter((k) => !ids.includes(k));
  assert.equal(ids.length, 32);
  assert.equal(rest.length, 1033);
  return [
    ...ids,
    ...Array.from({ length: 32 }, (_, i) => rest[Math.floor(((i + 0.5) * rest.length) / 32)]),
  ].sort((x, y) => x - y);
}

export async function verify(base = dir) {
  const hash = createHash('sha256');
  for (const k of await validationIds()) {
    const bytes = await readFile(new URL('sdk64/' + k + '.json', base));
    hash
      .update(String(k) + '\t')
      .update(bytes)
      .update('\n');
  }
  const digest = hash.digest('hex');
  assert.equal(digest, '65d5027b616b5ab92d88595e1b28b1cf95cec8d74c4cc7b26e0bd08635c26c55');
  console.log('64 pages checked', digest);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await verify();
