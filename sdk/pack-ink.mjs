import { basename } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { encoded as position } from '../ocr/hand-position-data.js';
import { opticalHead, positionHead } from '../ocr/hand-review-data.js';
import { encoded as latin } from '../ocr/hand-latin-data.js';
import { encoded as strip } from '../ocr/hand-strip-data.js';
export function packInk(files, pins) {
  const values = [position, opticalHead, latin, strip].map((v) => Buffer.from(v, 'base64'));
  const header = Buffer.alloc(16);
  values.forEach((a, i) => header.writeUInt32LE(a.length, 4 * i));
  const name = 'models/packed/ink-base.bin.gz';
  const bytes = gzipSync(Buffer.concat([header, ...values]), { level: 9 });
  files.set(name, bytes);
  pins[name] = createHash('sha256').update(bytes).digest('hex');
}
export function inkModules(build) {
  build.onLoad({ filter: /hand-(position|review|latin|strip)-data\.js$/ }, ({ path }) => {
    const name = basename(path).split('-')[1];
    const exports =
      name === 'review'
        ? `export const positionHead=${JSON.stringify(positionHead)}; export {review as opticalHead} from './ink-bundle.js';`
        : `export {${name} as encoded} from './ink-bundle.js';`;
    return { contents: exports };
  });
}
