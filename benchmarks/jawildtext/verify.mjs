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

// A fixed 64-page check for the default handheld build. Every example
// is from fold 0, so this SDK has seen none of its writers in training.
export async function penIds(fold, sample = false) {
  const groups = JSON.parse(await readFile(new URL('folds.json', dir), 'utf8'));
  const ids = groups[fold];
  if (!sample) return ids;
  assert.equal(fold, 0);
  return Array.from({ length: 64 }, (_, i) => ids[Math.floor(((i + 0.5) * ids.length) / 64)]);
}

export async function verify(base = dir, refined = false, ctc = false, pen = false) {
  const folder = pen ? 'pen64/' : ctc ? 'ctc64/' : refined ? 'refined64/' : 'sdk64/';
  const hash = createHash('sha256');
  for (const k of pen ? await penIds(0, true) : await validationIds()) {
    const bytes = await readFile(new URL(folder + k + '.json', base));
    hash
      .update(String(k) + '\t')
      .update(bytes)
      .update('\n');
  }
  const digest = hash.digest('hex');
  assert.equal(
    digest,
    pen
      ? '14b511c0a7e44fe59c800cd018d73fff49cd31cfbaa4311e96c952ad6595be02'
      : ctc
        ? 'e74efd170c8fe4a8f930d23f3395f6776796525fc8ab273df04322fa229c1b9b'
        : refined
          ? '01e10f655d681c5ee6e43fea35e0552412598f353142a88c371b86b92cb6d8d7'
          : 'c118222e6968efe535f74c715f03a1e021a8c00540d2d7df95acfd93374e9f14',
  );
  console.log('64 pages checked', digest);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await verify(
    dir,
    process.argv[2] === '--refined',
    process.argv[2] === '--ctc',
    process.argv[2] === '--pen',
  );
