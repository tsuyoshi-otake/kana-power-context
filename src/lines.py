"""Blind recognition of complete, pre-segmented lines. No class or script labels are used by the decoder."""

from sequence import trigram
from textfit import START, END, UNK
from dataset import *


def line_batch(lm, cl, c, v, weight=0.4, subtract=0.8, pad=UNK):
    # c.shape = (batch, positions, candidates)
    n, l, k = c.shape
    if l == 1:
        return c[:, :, 0]
    unary = v - (weight * subtract) * np.log(lm.p[c])
    h = lm.conditional(lm.p.size, c[:, 0, :, None], c[:, 1, None, :])
    alpha = (
        (unary[:, 0] + weight * np.log(lm.p[c[:, 0]]))[:, :, None]
        + weight * h
        + unary[:, 1, None, :]
    )
    forward = [alpha]
    tri = []
    prev = []
    for j in range(2, l):
        t = trigram(lm, c[:, j - 2], c[:, j - 1], c[:, j]) * weight
        tri.append(t)
        pair = alpha[:, :, :, None] + t
        prev.append(pair.argmax(1))
        alpha = pair.max(1) + unary[:, j, None, :]
        forward.append(alpha)
    row = np.arange(n)
    ids = np.empty((n, l), int)
    last = alpha.reshape(n, -1).argmax(1)
    ids[:, -2], ids[:, -1] = last // k, last % k
    a = np.empty_like(c, dtype=float)
    a[:, -1] = alpha.max(1)
    beta = np.zeros_like(alpha)
    for j in range(l - 1, 1, -1):
        ids[:, j - 2] = prev[j - 2][row, ids[:, j - 1], ids[:, j]]
        a[:, j - 1] = (forward[j - 1] + beta).max(2)
        beta = (tri[j - 2] + beta[:, None, :, :] + unary[:, j, None, None, :]).max(3)
    a[:, 0] = (forward[0] + beta).max(2)
    if l == 2:
        a[:, 1] = forward[0].max(1)
    path = np.take_along_axis(c, ids[:, :, None], 2)[:, :, 0]
    padded = np.pad(path, ((0, 0), (2, 2)), constant_values=pad)
    ctx = np.stack([padded[:, i : i + l] for i in [0, 1, 3, 4]], axis=-1).reshape(-1, 4)
    r = cl.boost(ctx, c.reshape(n * l, k), 0.95).reshape(n, l, k)
    w = a + 0.5 * r
    return np.take_along_axis(c, w.argmax(2)[:, :, None], 2)[:, :, 0]


def trial(key="cv"):
    from fit_eval import full_view, candidates
    from cloze import Cloze, torch
    from language import LM
    import re, collections

    torch.set_num_threads(3)
    yy, base, m = full_view(key)
    c, v = candidates(m, 10)
    letters = set(chars) - {"ケ"}
    regex = re.compile("[" + "".join(sorted(letters)) + "]{3,}")
    runs = sorted(
        set(
            word
            for _, s in json.loads(Path("cache/text_test.json").read_text())
            for word in regex.findall(s)
        )
    )
    table = {labels[int(y)]: np.flatnonzero(yy == y) for y in np.unique(yy)}
    rng = np.random.default_rng(801)
    bylen = collections.defaultdict(list)
    for word in runs:
        fold = int(rng.integers(5))
        bylen[len(word)].append([table[a][fold * 4 + rng.integers(4)] for a in word])
    lm = LM()
    cl = Cloze()
    observations = []
    for length, rows in sorted(bylen.items()):
        for j in range(0, len(rows), 128):
            loc = np.array(rows[j : j + 128])
            z = c[loc]
            pred = line_batch(lm, cl, z, v[loc])
            observations.append(
                np.stack([loc.ravel(), yy[loc].ravel(), z[:, :, 0].ravel(), pred.ravel()])
            )
    loc, y, image, pred = np.concatenate(observations, 1)
    res = {"runs": len(runs), "positions": len(y), "distinct_images": len(set(loc.tolist()))}
    for name, a in [("hiragana", hira), ("katakana", kata)]:
        idx = np.isin(y, [labels.index(s) for s in a])
        res[name] = {
            "classes": len(np.unique(y[idx])),
            "n": int(idx.sum()),
            "image": int((image[idx] == y[idx]).sum()),
            "joint": int((pred[idx] == y[idx]).sum()),
        }
    print(res)
    Path("results/lines_" + key + ".json").write_text(json.dumps(res, indent=2) + "\n")


if __name__ == "__main__":
    trial()
