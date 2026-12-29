import { createHandwritingReader as open } from './reader.js';
import { refineLine } from '../../ocr/hand-refine.js';

export function createHandwritingReader(read) {
  return open(read, refineLine);
}
