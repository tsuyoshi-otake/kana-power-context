import { refine as refineJapanese } from '../../ocr/refine.js';
import { edges } from '../../ocr/edges.js';
import { evidence as visualVote } from '../../ocr/evidence.js';
import { tune as adjustNotation } from '../../ocr/tune.js';
import { propose, select } from '../../ocr/alternate.js';
import { track } from '../../ocr/track.js';
import { rescue } from '../../ocr/columns.js';
import { rows as cleanRows } from '../../ocr/rows.js';
import { infill } from '../../ocr/infill.js';
import { pick } from '../../ocr/pick.js';
import { rescan, describe } from '../../ocr/reflow.js';
import { readCompounds, openTopics, useTopics } from '../../ocr/compounds.js';
import { recoverSeams } from '../../ocr/seam-reader.js';
import { recoverSpans } from '../../ocr/span.js';
import { rescanSymbols } from '../../ocr/symbols.js';
import { candidates, selectEchoes } from '../../ocr/echo.js';
import { recoverReadings } from '../../ocr/word-return.js';
import { restoreNotation } from '../../ocr/notation.js';
import { repairRows } from '../../ocr/row-repair.js';
import { recoverGridLabels } from '../../ocr/grid-margin.js';
import { tinyMarks } from '../../ocr/tiny-marks.js';
import { recoverPairs } from '../../ocr/visual-pairs.js';
import { retile } from '../../ocr/revisit.js';
import { pruneSpurious } from '../../ocr/prune.js';
import { recoverLoanCandidates } from '../../ocr/loan-candidates.js';
import { openFocus, scanFocus } from '../../ocr/focus-model.js';
import { restoreCandidates, restoreSlots } from '../../ocr/focus-read.js';
import { revisit } from '../../ocr/revisit.js';
import { recoverLoans } from '../../ocr/loan-repair.js';
import { recoverHeadings } from '../../ocr/notebook.js';
import { restoreMarks } from '../../ocr/marks.js';
import { refineLatin } from '../../ocr/latin-context.js';
import { openGaps } from '../../ocr/gap-model.js';
import { trimBinding } from '../../ocr/binding.js';
import { inflateModel } from './restore-tables.js';
import { combinePage } from '../../ocr/path-consensus.js';
import { trimPage } from '../../ocr/paper-edge.js';
import { openPeakReader } from '../../web/vision.js';
import { installInk } from '../../ocr/ink-bundle.js';
import { faintFallback } from '../../ocr/faint.js';
import { inOrder, withMissing } from '../../ocr/read-order.js';
import { cloze, penDetail, pageGray } from '../../ocr/extra-context.js';
import { openPhrases } from '../../ocr/stream-language.js';
import { supportFor } from '../../ocr/stream-support.js';
import { directContext, hybridContext } from '../../ocr/stream-preset.js';
import { openSequence } from '../../ocr/stream.js';
import { blend } from '../../ocr/stream-blend.js';
import { inkReader } from '../../ocr/stream-line.js';
import { sequencePreset, soloPreset } from '../../ocr/stream-preset.js';
import { language } from '../../ocr/pen-neighbors.js';
import { openFine } from '../../ocr/pen-finetune.js';
import { openInk } from '../../ocr/ink-adapter.js';
import { openWords } from '../../ocr/pen-lines.js';
import { openTerms } from '../../ocr/hand-terms.js';
import { createHandwritingReader as open, readLabels } from './reader.js';
import { fetchBytes } from '../../web/models.js';
import { jointReader } from '../../ocr/hand-japanese.js';
import { evidence } from '../../ocr/pen-adapt.js';
import { alternatives } from '../../ocr/pen-graph.js';
import { rerank, pathScore } from '../../ocr/pen-decode.js';
import { reviewed } from '../../ocr/hand-review.js';
import { statistics } from '../../ocr/pen-features.js';

export async function loadReview(read, bytes, expected, ink, inkDigest, tuning, tuneDigest) {
  const pinned = new Uint8Array(await crypto.subtle.digest('SHA-256', tuning));
  if (Array.from(pinned, (b) => b.toString(16).padStart(2, '0')).join('') !== tuneDigest)
    throw Error('Invalid update digest');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== expected)
    throw new Error('Invalid handwriting model');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x4a504c31) throw new Error('Invalid handwriting format');
  const a = 12 + view.getUint32(4, true);
  const b = a + view.getUint32(8, true);
  const context = language(tuning.subarray(364692));
  const fine = await openFine(
    read,
    bytes.subarray(12, a),
    tuning.subarray(0, 364692),
    ink === null,
  );
  const { net, visit } = fine;
  const counts = statistics(bytes.subarray(a, b));
  const score = ink === null ? null : pathScore(bytes.subarray(b));
  const data = await read('models/packed/lexicon.bin');
  const checksum = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  if (
    Array.from(checksum, (b) => b.toString(16).padStart(2, '0')).join('') !==
    'c7659df9de1147df938719e1c0b926af318367e0cfe1675bab74ed8d845bbe6c'
  )
    throw new Error('Invalid word table');
  if (ink !== null) await validate(ink, inkDigest, 'glyph model');
  let words, classifier;
  const review = ({ line, cells, initial, ps, base, reader }) => {
    const adapted = evidence(line, cells, net);
    return rerank(
      line,
      base,
      reviewed(line, cells, reader),
      initial,
      ps,
      adapted,
      alternatives(line, reader),
      reader,
      counts,
      score,
      (words ??= openWords(data, reader.language.symbols, reader.terms)),
      (classifier ??= openInk(ink, reader.language.symbols)),
      visit,
      context,
    );
  };
  return {
    fine,
    review,
    counts,
    context,
    lex: () => words,
    prepare: (reader) => {
      words ??= openWords(data, reader.language.symbols, reader.terms);
    },
  };
}
async function validate(bytes, digest, what) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  if (Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('') !== digest)
    throw Error('Invalid ' + what + ' digest');
}
export async function createHandwritingReader(
  read = fetchBytes,
  {
    mode = 'hybrid',
    rescore = true,
    consensus = true,
    repair = true,
    focus = true,
    refine = true,
    expand = true,
    recovery = true,
    compare = true,
    onStage,
    marginLabels = true,
    numericMarks = false,
  } = {},
) {
  if (!['hybrid', 'previous', 'direct', 'layout', 'combined', 'shared'].includes(mode))
    throw Error('Unknown OCR mode');
  if (typeof PEN_DIGEST !== 'string') throw Error('Build with --pen-paths');
  const unpack = async (path) => {
    // These models retain their existing SDK paths. Only their transport changes.
    if (
      [INK_PATH, SEQUENCE_PATH, CTX_PATH, VISION_PATH, DETAIL_PATH, GAP_PATH, FOCUS_PATH].includes(
        path,
      )
    ) {
      const raw = await read(path);
      if (path === SEQUENCE_PATH) await validate(raw, EXTRA_PINS[path], 'sequence');
      return inflateModel(path, raw, PHRASES_PATH);
    }
    if (
      ![
        'models/packed/lexicon.bin',
        'models/packed/hand-ctc.bin',
        'models/packed/terms.bin',
        'models/packed/hand-ink.bin',
        PEN_PATH,
        TUNE_PATH,
        PHRASES_PATH,
      ].includes(path)
    )
      return read(path);
    const data = await read(path + '.gz');
    if (path === PHRASES_PATH) await validate(data, PHRASES_DIGEST, 'language');
    return inflateModel(path, data, PHRASES_PATH);
  };
  async function loadExtra(path) {
    const raw = await unpack(path);
    await validate(raw, EXTRA_PINS[path], path);
    return raw;
  }
  if (mode !== 'direct') {
    const data = await loadExtra('models/packed/ink-base.bin.gz');
    const bytes = await new Response(
      new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer();
    installInk(new Uint8Array(bytes));
  }
  const [w, ink, tune, sequence, ng, ctx, vision, detail] = await Promise.all([
    unpack(PEN_PATH),
    mode === 'direct' ? null : unpack(INK_PATH),
    unpack(TUNE_PATH),
    unpack(SEQUENCE_PATH),
    unpack(PHRASES_PATH),
    loadExtra(CTX_PATH),
    loadExtra(VISION_PATH),
    ['hybrid', 'combined'].includes(mode) ? loadExtra(DETAIL_PATH) : null,
  ]);
  await validate(sequence, SEQUENCE_DIGEST, 'sequence');
  const { fine, counts, review, lex, prepare, context } = await loadReview(
    unpack,
    w,
    PEN_DIGEST,
    ink,
    INK_DIGEST,
    tune,
    TUNE_DIGEST,
  );
  const stream = openSequence(fine, sequence, vision);
  const revise = openPhrases(ng);
  const gaps =
    mode === 'hybrid' && consensus && repair ? openGaps(await loadExtra(GAP_PATH)) : null;
  const detector =
    gaps && focus ? openFocus(fine.net, await loadExtra(FOCUS_PATH), tune, sequence) : null;
  const window = cloze(fine.net, ctx),
    inspect = detail ? penDetail(fine.net, detail) : null;
  const labels = await readLabels(unpack);
  const peaks = rescore ? await openPeakReader(unpack, labels) : null;
  if (mode === 'direct') {
    const data = await unpack('models/packed/terms.bin');
    await validate(
      data,
      '51179bdf0c6dca12b3e700682c01fa7bbdcff58c650d27390f91ca2596216960',
      'terms',
    );
    prepare({ language: { symbols: labels }, terms: openTerms(data, labels) });
    return inkReader(stream, { lex: lex(), counts, context, revise, window, peaks });
  }
  const direct = mode === 'shared';
  const settings = direct ? { solo: true, ...soloPreset, context } : sequencePreset;
  let dictionary;
  if (mode === 'hybrid' && expand && refine && detector) {
    const packed = await loadExtra('data/related.txt.gz');
    const bytes = await new Response(
      new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer();
    dictionary = openTopics(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }
  let support = [];
  function process(rows, reader) {
    support = [];
    return rows.map(({ line, cells }) => {
      const observation = stream.predict(line);
      const updated = blend(cells, observation, line, reader.pair, counts, {
        ...settings,
        lex: lex(),
      });
      support.push(supportFor(updated, observation, line));
      return { line, cells: updated };
    });
  }
  const post = mode === 'previous' || mode === 'layout' ? null : process;
  const pipeline = jointReader(
    fine.net,
    review,
    true,
    post,
    mode === 'hybrid' || mode === 'layout',
  );
  pipeline.literal = direct;
  pipeline.prepare = prepare;
  const page = await open(unpack, pipeline);
  const fallback = inkReader(stream, { lex: lex(), counts, context, revise, window, peaks });
  function pass(args, recover, layout) {
    support = [];
    const result = page(args[0], args[1], args[2], args[3], layout);
    if (!post) return result;
    const hints = result.lines.map((l, i) => {
      const alternatives = support[i] ?? [];
      return alternatives.slice(Math.max(0, alternatives.length - l.characters.length));
    });
    const cells = result.lines.flatMap((line) => line.characters);
    const gray = inspect && pageGray(args[0], args[1], args[2]);
    const shapes = inspect && inspect(gray, args[1], args[2], cells);
    const recognized = revise(
      result.lines,
      direct,
      { ...(direct ? directContext : hybridContext), lex: lex(), shapes, cloze: window(cells) },
      hints,
    );
    const sorted = inOrder(recognized, result.vertical);
    const lines =
      mode === 'hybrid'
        ? withMissing(sorted, result.vertical, () => fallback.once(args[0], args[1], args[2]))
        : sorted;
    const pageResult = { ...result, lines, text: lines.map((l) => l.text).join('\n') };
    if (mode !== 'hybrid') return pageResult;
    const [pixels, w, h] = args;
    const trimmed = trimPage(faintFallback(pageResult, pixels, w, h, fallback.once), pixels, w, h);
    if (!consensus || !trimmed.text) return trimmed;
    const alternate = fallback(pixels, w, h);
    const fused = combinePage(
      trimmed,
      alternate,
      lex(),
      revise,
      gaps,
      gaps && { gray, window, inspect, w, h },
    );
    if (!gaps) return fused;
    const clean = refineLatin(trimBinding(fused, pixels, w, h));
    const marked = restoreMarks(clean, pixels, w, h, revise, numericMarks);
    if (!detector || !marked.text || marked.text.length > 4096) return marked;
    const examined = revisit(marked, {
      gray,
      w,
      h,
      inspect,
      window,
      gaps,
      revise,
      lex: lex(),
      peaks,
    });
    const words = recoverLoans(examined, pixels, w, h, lex(), revise, gaps);
    const scans = scanFocus(detector, pixels, w, h, words.vertical);
    const chosen = restoreCandidates(words, scans, lex(), revise, gaps);
    const located = restoreSlots(chosen, scans, lex(), revise, gaps, w, h);
    const headed = recoverHeadings(located, pixels, w, h);
    const restored = recoverLoanCandidates(headed, lex(), revise);
    const current = pruneSpurious(restored, gray, w, h);
    if (!refine) return current;
    const features = candidates(current, {
      gray,
      w,
      h,
      lex: lex(),
      revise,
      gaps,
      window,
      inspect,
      peaks,
      scans,
    });
    const readings = recoverReadings(current, lex(), revise);
    const pairs = recoverPairs(readings, { gray, w, h, peaks, retile, lex: lex(), revise });
    const notation = restoreNotation(pairs, revise);
    const echo = selectEchoes(notation, features);
    const rows = repairRows(echo, pixels, w, h);
    const grids = marginLabels ? recoverGridLabels(rows, pixels, w, h) : rows;
    const hybrid = tinyMarks(grids, pixels, w, h, revise, numericMarks);
    if (!expand || !hybrid.text) return hybrid;
    const views = rescan(hybrid, gray, w, h, peaks);
    const visual = describe(hybrid, views, {
      lex: lex(),
      revise,
      scans,
      direct: alternate,
      inspect,
      gray,
      w,
      h,
    });
    const seams = recoverSeams(hybrid, { gray, w, h, peaks, lex: lex(), revise });
    const compounds = readCompounds(seams, hybrid, visual, lex(), revise);
    const topics = useTopics(compounds, hybrid, visual, dictionary, lex(), revise);
    const spans = recoverSpans(topics, pixels, w, h, lex(), revise);
    const automatic = rescanSymbols(spans, pixels, w, h);
    if (!recover) return automatic;
    const resources = { direct: alternate, scans, gray, w, h, lex: lex(), revise, peaks, pixels };
    const cleaned = cleanRows(automatic, resources);
    const filled = infill(cleaned, resources);
    const picked = pick(filled, resources);
    const restoredPage = rescue(picked, {
      ...resources,
      read: (...params) => pass(params, false),
      readLine: fallback.line,
    });
    const original = restoredPage === picked ? track(picked, alternate) : restoredPage;
    if (!compare) return original;
    return polish(original, resources, hybrid, visual);
  }
  function polish(original, resources, initial, visual) {
    const { w, h } = resources;
    const refined = refineJapanese(original, resources);
    const sided = edges(refined, resources);
    const voted = visualVote(sided, initial, visual);
    const notation = adjustNotation(voted, resources);
    const option = propose(original, resources);
    let result = notation;
    if (option) {
      const alt = pass([option.image, w, h], false, option.layout);
      result = select(notation, alt, option.type);
    }
    if (typeof onStage === 'function') {
      onStage('original', original);
      onStage('refined', refined);
      onStage('sided', sided);
      onStage('evidence', voted);
      onStage('notation', notation);
      onStage('hybrid', result);
    }
    return result;
  }
  return Object.assign(
    (...args) => {
      const out = pass(args, recovery);
      if (
        out.text ||
        !compare ||
        !recovery ||
        mode !== 'hybrid' ||
        !consensus ||
        !detector ||
        !refine ||
        !expand
      )
        return out;
      const [pixels, w, h] = args;
      if (w * h > 5000000) return out;
      return polish(out, { pixels, w, h, gray: pageGray(pixels, w, h) });
    },
    {
      line: fallback.line,
    },
  );
}
