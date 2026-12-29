// Each algorithm snapshot references this one pair of dependencies.
// Run from the project root. No model, npm dependency or font download.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const local = (file) => import(pathToFileURL(resolve(file)));
export const { decode, linear } = await local('web/models.js');
export const { encoded } = await local('ocr/hand-latin-data.js');
