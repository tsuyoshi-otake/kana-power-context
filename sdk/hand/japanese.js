import { createHandwritingReader as open } from './reader.js';
import { fetchBytes } from '../../web/models.js';
import { openCTC } from '../../ocr/hand-ctc-net.js';
import { jointReader } from '../../ocr/hand-japanese.js';

export async function createHandwritingReader(read = fetchBytes) {
  return open(read, jointReader(await openCTC(read)));
}
