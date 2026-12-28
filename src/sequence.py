"""Trigram max-sum on an odd-length window. Marginalize all neighbor candidates by maximization."""

from language import LM
from textfit import START, END
import numpy as np


def trigram(lm, a, b, c):
    t = lm.conditional(a[:, :, None, None], b[:, None, :, None], c[:, None, None, :])
    return np.where((b == END)[:, None, :, None] | (c == START)[:, None, None, :], 0, t).astype("f")


def sequence(lm, all_c, all_v, params=(0.4, 0.8)):
    weight, discount = params
    scores = []
    paths = []
    length = len(all_c)
    mid = length // 2
    assert length % 2 and length >= 5
    for ix in range(0, len(all_c[0]), 96):
        c = [v[ix : ix + 96] for v in all_c]
        v = [v[ix : ix + 96] for v in all_v]
        row = np.arange(len(c[0]))
        u = [a - weight * discount * np.log(lm.p[b]) for a, b in zip(v, c)]
        a, b = c[:2]
        first = lm.conditional(lm.p.size, a[:, :, None], b[:, None, :])
        first = np.where(
            (a == START)[:, :, None], lm.conditional(START, a[:, :, None], b[:, None, :]), first
        )
        first = np.where((b == START)[:, None, :], 0, first)
        L = (u[0] + weight * np.log(lm.p[a]))[:, :, None] + u[1][:, None, :] + weight * first
        ptr = {}
        for j in range(mid - 1):
            m = L[:, :, :, None] + weight * trigram(lm, *c[j : j + 3])
            ptr[j] = m.argmax(1)
            L = m.max(1) + u[j + 2][:, None, :]
        R = u[-1][:, None, :]
        for j in range(length - 3, mid - 1, -1):
            m = R[:, None, :, :] + weight * trigram(lm, *c[j : j + 3])
            ptr[j + 2] = m.argmax(3)
            R = m.max(3) + u[j + 1][:, None, :]
        m = L[:, :, :, None] + weight * trigram(lm, *c[mid - 1 : mid + 2]) + R[:, None, :, :]
        z = m.max((1, 3))
        scores.append(z)
        p = [None] * length
        p[mid] = z.argmax(1)
        pair = m[row, :, p[mid], :].reshape(len(row), -1).argmax(1)
        p[mid - 1] = pair // m.shape[-1]
        p[mid + 1] = pair % m.shape[-1]
        for j in reversed(range(mid - 1)):
            p[j] = ptr[j][row, p[j + 1], p[j + 2]]
        for j in range(mid + 2, length):
            p[j] = ptr[j][row, p[j - 2], p[j - 1]]
        paths.append(np.stack([a[row, b] for a, b in zip(c, p)], axis=1))
    return np.vstack(scores), np.vstack(paths)
