// The only model files that differ between v0.3.0 and v0.4.0.
// Use the same Wasm, auxiliary networks and context models for both.
import { readFile } from 'node:fs/promises';
import { openSingle } from '../web/models.js';

export function openPrevious() {
  return openSingle((path) => {
    if (path === 'web/single.json') return readFile('cache/v3/single.json');
    if (path === 'models/packed/single/power_ascii.kpc')
      return readFile('cache/v3/power_ascii.kpc');
    return readFile(path);
  });
}
