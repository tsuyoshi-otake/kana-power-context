// The Pages worker and the standalone SDK run the same compiled reader.
// Translate only the repository's shared model paths, not the input pixels.
import { createHandwritingReader as open } from '../sdk/hand/web/reader.mjs?v=110';
import { readHandFile } from '../sdk/hand-files.js?v=110';

async function fetchFile(path) {
  const response = await fetch(new URL('../' + path, import.meta.url), { cache: 'no-cache' });
  if (!response.ok) throw new Error(path + ' (HTTP ' + response.status + ')');
  return new Uint8Array(await response.arrayBuffer());
}

export function createHandwritingReader(read = fetchFile, options) {
  return open((path) => readHandFile(path, read), options);
}
