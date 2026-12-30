import { inflateModel } from './restore-tables.js';
import { openPeakReader } from '../../web/vision.js';
import { cloze } from '../../ocr/extra-context.js';
import { openPhrases } from '../../ocr/stream-language.js';
// Peak rescoring uses the shared optical weights, with no cut graph or position detector.
// It reads the same packed layers as mode "direct" in the combined SDK.
import { fetchBytes } from '../../web/models.js';
import { config } from '../../ocr/hand-ctc-config.js';
import { openCTC } from '../../ocr/hand-ctc-net.js';
import { powerBlocks } from '../../ocr/pen-weights.js';
import { openTerms } from '../../ocr/hand-terms.js';
import { openWords } from '../../ocr/pen-lines.js';
import { readLabels } from './reader.js';
import { language } from '../../ocr/pen-neighbors.js';
import { statistics } from '../../ocr/pen-features.js';
import { openSequence } from '../../ocr/stream.js';
import { inkReader } from '../../ocr/stream-line.js';
export async function createHandwritingReader(
  read = fetchBytes,
  { mode = 'direct', rescore = true } = {},
) {
  if (mode !== 'direct') throw Error('This build supports direct mode only');
  const pins = ASSET_HASHES;
  async function get(path) {
    const compressed = Object.hasOwn(pins, path + '.gz');
    const name = compressed ? path + '.gz' : path;
    if (!Object.hasOwn(pins, name)) throw Error('Invalid path');
    const raw = await read(name);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
    if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== pins[name])
      throw Error(path === SEQUENCE_PATH ? 'Invalid sequence digest' : 'Invalid asset ' + name);
    if (!compressed && ![SEQUENCE_PATH, CTX_PATH, VISION_PATH].includes(path)) return raw;
    return inflateModel(path, raw, PHRASES_PATH);
  }
  const [raw, block, symbols, terms, lex, ng, ctx, vision] = await Promise.all([
    get('models/pen/line.bin'),
    get(SEQUENCE_PATH),
    readLabels(get),
    get('models/packed/terms.bin'),
    get('models/packed/lexicon.bin'),
    get(PHRASES_PATH),
    get(CTX_PATH),
    get(VISION_PATH),
  ]);
  const countsEnd = 257344 + 39000,
    alphaEnd = countsEnd + 1080;
  const prior = powerBlocks(raw.subarray(0, 257344));
  const update = powerBlocks(raw.subarray(alphaEnd, raw.length - 16200));
  const net = await openCTC(
    get,
    null,
    (layer) => {
      prior.update(layer);
      const add = update.layer(layer.rows, layer.cols, 5);
      for (let i = 0; i < layer.w.length; i++) layer.w[i] += add.w[i];
      layer.bias = add.bias;
    },
    true,
  );
  prior.end();

  update.end();
  const labels = [
    ...(config.alphabet +
      new TextDecoder('utf-16le', { fatal: true }).decode(raw.subarray(countsEnd, alphaEnd))),
  ];
  if (labels.length !== 922 || new Set(labels).size !== 922) throw Error('Invalid classes');
  return inkReader(openSequence({ net, labels }, block, vision), {
    peaks: rescore ? await openPeakReader(get, symbols) : null,
    revise: openPhrases(ng),
    window: cloze(net, ctx),
    lex: openWords(lex, symbols, openTerms(terms, symbols)),
    context: language(raw.subarray(-16200)),
    counts: statistics(raw.subarray(257344, countsEnd)),
  });
}
