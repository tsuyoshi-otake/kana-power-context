// Port of src/lines.py with variable candidate counts (e.g. punctuation).
// A state stores the last two character indices. Keep every pair so a locally
// weak candidate can still win after reading the rest of the line.
export function decodeLine(rows, { prior, conditional, boost, unknown }, handwriting = false) {
  if (rows.length < 2) return rows;
  // Avoid rewarding a class absent from the language corpus just because
  // its prior is close to zero. Keep its visual score and candidacy intact.
  const lmWeight = handwriting ? 0.3 : 0.4;
  const priorWeight = handwriting ? 0.18 : 0.32;
  const clozeWeight = handwriting ? 0.3 : 0.5;
  const values = rows.map((row) =>
    row.map(({ id, score }) => score - priorWeight * Math.log(Math.max(0.000003, prior[id]))),
  );
  const forward = [],
    back = [],
    transitions = [];
  const first = rows[0],
    second = rows[1];
  forward[1] = first.flatMap(({ id: a }, i) =>
    second.map(
      ({ id: b }, j) =>
        values[0][i] +
        lmWeight * (Math.log(prior[a]) + conditional(prior.length, a, b)) +
        values[1][j],
    ),
  );
  const last = rows.length - 1;
  for (let t = 2; t <= last; t++) {
    const [A, B, C] = rows.slice(t - 2, t + 1);
    const pairs = B.length * C.length;
    const next = (forward[t] = new Float64Array(pairs).fill(-Infinity));
    const prev = (back[t] = new Uint8Array(pairs));
    const tri = (transitions[t] = new Float64Array(A.length * pairs));
    for (let a = 0; a < A.length; a++)
      for (let b = 0; b < B.length; b++)
        for (let c = 0; c < C.length; c++) {
          const bc = b * C.length + c;
          const edge = (tri[a * pairs + bc] =
            values[t][c] + lmWeight * conditional(A[a].id, B[b].id, C[c].id));
          const s = forward[t - 1][a * B.length + b] + edge;
          if (s > next[bc]) {
            next[bc] = s;
            prev[bc] = a;
          }
        }
  }
  // Recover the best path and the best complete score conditioned on each
  // possible letter. The four neighbours for the short predictor come from
  // that path, never from text or labels supplied by the user.
  const best = forward[last].indexOf(Math.max(...forward[last]));
  const path = new Array(rows.length);
  path[last] = best % rows[last].length;
  path[last - 1] = Math.floor(best / rows[last].length);
  const scores = rows.map((row) => row.map(() => -Infinity));
  let tail = new Float64Array(forward[last].length);
  for (let t = last; t >= 1; t--) {
    const B = rows[t - 1].length,
      C = rows[t].length;
    for (let b = 0; b < B; b++)
      for (let c = 0; c < C; c++) {
        const i = b * C + c,
          s = forward[t][i] + tail[i];
        scores[t][c] = Math.max(scores[t][c], s);
        if (t === 1) scores[0][b] = Math.max(scores[0][b], s);
      }
    if (t === 1) break;
    path[t - 2] = back[t][path[t - 1] * C + path[t]];
    const next = new Float64Array(forward[t - 1].length).fill(-Infinity);
    for (let ab = 0; ab < next.length; ab++)
      for (let c = 0; c < C; c++)
        next[ab] = Math.max(next[ab], transitions[t][ab * C + c] + tail[(ab % B) * C + c]);
    tail = next;
  }
  const ids = path.map((j, t) => rows[t][j].id);
  return rows.map((row, t) => {
    const context = [-2, -1, 1, 2].map((d) => ids[t + d] ?? unknown);
    const extra = boost(
      context,
      row.map((r) => r.id),
    );
    return row
      .map(({ id }, i) => ({ id, score: scores[t][i] + clozeWeight * extra[i] }))
      .sort((a, b) => b.score - a.score);
  });
}
