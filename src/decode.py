"""Max-sum decoding for five neighboring images. Language scores have a common prior correction."""

from language import LM
from textfit import START, END, UNK
import numpy as np


def posterior(lm, c, z, context, params):
    # Support a given context, with no need to know the script.
    left, prev, nxt, right = [t[:, None] for t in context.T]
    q = lm.conditional(left, prev, c) + lm.conditional(prev, c, nxt) + lm.conditional(c, nxt, right)
    p = np.log(lm.p[c])
    return np.stack([c[np.arange(len(c)), (z + w * (q - a * p)).argmax(1)] for w, a in params])


def factors(lm, c):
    a, b, m, d, e = c
    ab = lm.conditional(START, a[:, :, None], b[:, None, :])
    # The left edge can begin midsentence. Back off to P(b|a) there.
    left = lm.conditional(lm.p.size, a[:, :, None], b[:, None, :])
    left = np.where((a == START)[:, :, None], ab, left)
    left = np.where((b == START)[:, None, :], 0.0, left)

    def join(x, y, z):
        t = lm.conditional(x[:, :, None, None], y[:, None, :, None], z[:, None, None, :])
        t = np.where((y == END)[:, None, :, None], 0.0, t)
        return t.astype("f")

    return left, join(a, b, m), join(b, m, d), join(m, d, e)


def dp(lm, C, Z, cen, zcen, settings):
    # Center and surrounding characters may have different numbers of hypotheses.
    answers = []
    for j in range(0, len(cen), 64):
        sl = slice(j, j + 64)
        c = list(C[sl].transpose(1, 0, 2))
        v = list(Z[sl].transpose(1, 0, 2))
        c[2] = cen[sl]
        v[2] = zcen[sl]
        prior = [np.log(lm.p[t]) for t in c]
        left, A, B, D = factors(lm, c)
        rows = []
        for weight, discount in settings:
            u = [f - weight * discount * p for f, p in zip(v, prior)]
            # The first symbol has no predecessor. Discount its unigram at most once.
            t = u[0] + weight * prior[0]
            l = (t[:, :, None, None] + weight * (left[:, :, :, None] + A)).max(1) + u[1][:, :, None]
            r = (u[4][:, None, None, :] + weight * D).max(3) + u[3][:, None, :]
            w = (l[:, :, :, None] + r[:, None, :, :] + weight * B).max((1, 3)) + u[2]
            rows.append(c[2][np.arange(len(w)), w.argmax(1)])
        answers.append(np.stack(rows))
    return np.concatenate(answers, 1)
