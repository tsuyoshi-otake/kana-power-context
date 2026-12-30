import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDemoReader } from '../web/demo-worker.js';
import { openSingle } from '../web/models.js';
import { loadVision, rank } from '../web/vision.js';
import { loadLanguage } from '../web/language.js';
import { normalize, roughScores } from '../web/image.js';

function mountain() {
  const ink = new Uint8Array(100 * 100);
  for (let y = 15; y < 85; y++) {
    ink.fill(255, y * 100 + 48, y * 100 + 53);
    if (y < 40) continue;
    ink.fill(255, y * 100 + 18, y * 100 + (y >= 80 ? 82 : 23));
    ink.fill(255, y * 100 + 77, y * 100 + 82);
  }
  return normalize(ink, 100, 100);
}

test('the demo shares image assets and keeps v1.1.0 context candidates', async () => {
  const loaded = [];
  const recognize = await createDemoReader(async (path) => {
    if (path.endsWith('.kpc')) loaded.push(path);
    const language = path === 'web/packed.json' || /^models\/packed\/[^/]+\.kpc$/.test(path);
    return readFile(language ? path : 'sdk/print/' + path);
  });
  const pixels = mountain();
  const image = { imageId: 1, pixels };
  const normal = await recognize(image);
  assert.equal(normal.ranked[0], '山');
  assert.equal(normal.context, false);
  assert.equal(loaded.length, 3);
  const model = await openSingle(readFile);
  const first = await loadVision(model);
  const language = await loadLanguage(model);
  const names = (v) => v.slice(0, 5).map(({ id }) => model.labels[id]);
  for (const rough of [false, true]) {
    const z = first(pixels.big, pixels.small);
    const raw = rank(rough ? roughScores(first, pixels.big, z) : z, model.profile);
    for (const [left, right] of [['富士', 'に登る'], ['', '道']]) {
      const result = await recognize({ ...image, left, right, rough });
      assert.equal(result.context, true);
      assert.deepEqual(result.plain, names(raw));
      assert.deepEqual(result.ranked, names(language(raw, left, right)));
    }
  }
  assert.deepEqual(await recognize(image), normal);
  assert.equal(loaded.length, 6);
  assert.equal(new Set(loaded).size, 6);
});

test('failure to load the language model is reported and retried on demand', async () => {
  let attempts = 0;
  const recognize = await createDemoReader(
    (path) => readFile('sdk/print/' + path),
    async () => {
      if (!attempts++) throw Error('offline');
      return (r) => r;
    },
  );
  const query = { pixels: mountain(), left: '富士' };
  const fallback = await recognize(query);
  assert.equal(fallback.warning, true);
  assert.equal(fallback.context, false);
  assert.equal(fallback.ranked[0], '山');
  assert.equal((await recognize(query)).context, true);
  assert.equal(attempts, 2);
});

test('README distinguishes the normal single-image result from the other OCR paths', async () => {
  const intro = (await readFile('README.md', 'utf8')).split('## 1文字認識の評価')[0];
  assert.match(intro, /99\.83%.*文脈を使わない1文字認識/);
  for (const name of ['文脈補正', '手書き原稿・Recheck 9', 'A4全文OCR', '納品書・見積書'])
    assert.ok(intro.split('\n').some((line) => line.includes(name) && line.includes('対象外')));
});
