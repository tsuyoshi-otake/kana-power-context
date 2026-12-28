"""Optimize on validation sentences only. Evaluation sentences remain separate."""

from fit_eval import *
from cloze import Cloze
from decode import factors


def marginal(lm, C, Z, candidate, center, weight, discount):
    # Return the best neighboring path for every allowed center. Never observe the held out letter.
    score = []
    lefts = []
    ends = []
    for j in range(0, len(C), 64):
        sl = slice(j, j + 64)
        c = list(C[sl].transpose(1, 0, 2))
        v = list(Z[sl].transpose(1, 0, 2))
        c[2] = candidate[sl]
        v[2] = center[sl]
        prior = [np.log(lm.p[t]) for t in c]
        left, A, B, D = factors(lm, c)
        u = [f - weight * discount * p for f, p in zip(v, prior)]
        t = u[0] + weight * prior[0]
        l = t[:, :, None, None] + weight * (left[:, :, :, None] + A)
        r = u[4][:, None, None, :] + weight * D
        m = (
            (l.max(1) + u[1][:, :, None])[:, :, :, None]
            + (r.max(3) + u[3][:, None, :])[:, None, :, :]
            + weight * B
        )
        row = np.arange(len(m))[:, None]
        p = np.arange(m.shape[2])[None, :]
        ji = m.transpose(0, 2, 1, 3).reshape(len(m), m.shape[2], -1).argmax(2)
        l1, r1 = ji // m.shape[3], ji % m.shape[3]
        l2 = l.argmax(1)[row, l1, p]
        r2 = r.argmax(3)[row, p, r1]
        side = np.stack([c[0][row, l2], c[1][row, l1], c[3][row, r1], c[4][row, r2]], 2)
        w = m.max((1, 3)) + u[2]
        score.append(w)
        lefts.append(side[np.arange(len(m)), w.argmax(1)])
    return np.concatenate(score), np.concatenate(lefts)


def masked_guess(lm, context, c, z, setting):
    (a, b, d, e) = [x[:, None] for x in context.T]
    return z + setting[0] * (
        lm.conditional(a, b, c)
        + lm.conditional(b, c, d)
        + lm.conditional(c, d, e)
        - setting[1] * np.log(lm.p[c])
    )


def choose(scores, c):
    return c[np.arange(len(c)), scores.argmax(1)]


def dev():
    torch.set_num_threads(4)
    y, z, m = full_view()
    c, v = candidates(m, 48)
    C, Z, ctx = windows("cv", c, v, "valid", 10)
    lm = LM()
    cl = Cloze()
    print("class baseline", counts([c[:, 0]], y), flush=True)
    for weight, discount in [(0.4, 0.8), (0.25, 1.0), (0.45, 1.0), (0.3, 0.55)]:
        score, context = marginal(lm, C, Z, c, v, weight, discount)
        gold = masked_guess(lm, ctx, c, v, (weight, discount))
        print("tri", weight, discount, counts([choose(gold, c), choose(score, c)], y), flush=True)
        for p in [0.55, 0.95]:
            a = cl.boost(context, c, p)
            b = cl.boost(ctx, c, p)
            for t in [0.25, 0.5, 0.75, 1.0, 1.25]:
                print(
                    p, t, counts([choose(gold + t * b, c), choose(score + t * a, c)], y), flush=True
                )


if __name__ == "__main__":
    dev()
