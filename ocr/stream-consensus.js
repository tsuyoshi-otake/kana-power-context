// Align two independently decoded strings, allowing skips on either side.
export function align(a, b, score) {
  const w = b.length + 1;
  const cost = new Float64Array((a.length + 1) * w),
    op = new Uint8Array(cost.length);
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const k = i * w + j;
      const skipA = cost[k - w],
        skipB = cost[k - 1],
        pair = cost[k - w - 1] + score(a[i - 1], b[j - 1]);
      if (pair > Math.max(skipA, skipB)) {
        cost[k] = pair;
        op[k] = 3;
      } else if (skipA >= skipB) {
        cost[k] = skipA;
        op[k] = 1;
      } else {
        cost[k] = skipB;
        op[k] = 2;
      }
    }
  const output = [];
  for (let i = a.length, j = b.length; i || j; ) {
    const code = !i ? 2 : !j ? 1 : op[i * w + j];
    output.push([code & 1 ? a[--i] : null, code & 2 ? b[--j] : null]);
  }
  return output.reverse();
}
export function collapse(events, cut = 0) {
  const peaks = [];
  let last = null;
  for (const p of events) {
    if (p.gap < cut) {
      last = null;
      continue;
    }
    if (last && p.t === last.t + 1 && p.c === last.c) {
      if (peaks.at(-1).gap < p.gap) peaks[peaks.length - 1] = p;
    } else peaks.push(p);
    last = p;
  }
  return peaks;
}
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
function consensus(group, count) {
  let mass = 0,
    x = 0,
    bestGap = 0;
  const votes = new Map();
  for (const p of group) {
    const strength = sigmoid(1 + p.gap * 0.78);
    const w = strength * (0.4 + 0.6 * p.prob);
    mass += w;
    x += w * p.mid;
    bestGap += p.gap;
    for (const [c, d] of p.ranks) {
      const score = strength * p.prob * Math.exp(0.8 * d);
      votes.set(c, (votes.get(c) ?? 0) + score);
    }
  }
  const ranks = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  const [c, s] = ranks[0];
  return {
    mid: x / mass,
    c,
    prob: s / count,
    support: group.length / count,
    agree: group.filter((p) => p.c === c).length / count,
    gap: bestGap / group.length,
    ranks: ranks.slice(0, 10).map(([c, q]) => [c, q / count]),
    group,
  };
}
export function readSequence({ views, side }, { cut = 0, threshold = 0.5, one = false } = {}) {
  if (!views.length) return [];
  const sequences = views.slice(0, one ? 1 : views.length).map((t) => collapse(t, cut));
  let row = [];
  for (const ps of sequences) {
    const path = align(row, ps, (a, b) => {
      const d = Math.abs(a.mid - b.mid) / side;
      return d > 0.62 ? -1 : 1.28 - 3.3 * d + (a.c === b.c ? 0.9 : 0);
    });
    row = path.map(([a, b]) => (b ? consensus([...(a?.group ?? []), b], sequences.length) : a));
  }
  return row.filter((a) => a.support >= threshold).sort((a, b) => a.mid - b.mid);
}
// Output geometry is derived *after* decoding. The result never determines
// the number or identity of labels emitted by the CTC network.
export function streamCells(row, line, side) {
  const vertical = !!line.vertical;
  const bound = vertical ? line.h : line.w,
    across = vertical ? line.w : line.h;
  return row.map((p, i) => {
    const a = row[i - 1],
      b = row[i + 1];
    const left = Math.max(
      0,
      Math.min(bound - 1, Math.round(Math.max(p.mid - 0.54 * side, a ? (p.mid + a.mid) / 2 : 0))),
    );
    const right = Math.max(
      left + 1,
      Math.min(bound, Math.round(Math.min(p.mid + 0.54 * side, b ? (b.mid + p.mid) / 2 : bound))),
    );
    let lo = Math.max(0, Math.floor((across - side * 1.06) / 2)),
      hi = across - lo;
    if (line.axis) {
      const cross = line.axis.center + line.axis.slope * (p.mid - bound / 2);
      lo = Math.min(across - 1, Math.max(0, Math.floor(cross - 0.53 * side)));
      hi = Math.max(lo + 1, Math.min(across, Math.ceil(cross + 0.53 * side)));
    }
    const rect = vertical
      ? { x: lo, y: left, width: hi - lo, height: right - left }
      : { x: left, y: lo, width: right - left, height: hi - lo };
    return { ...rect, plain: p.c, choices: p.ranks.slice(0, 5).map((a) => a[0]), confidence: p.prob };
  });
}
