"""Trigram scores from 8 seed bytes per occupied block of ten continuations."""

import numpy as np
from textfit import V, G, UNK, START, END, EMPTY, codes
from power import powers


def slot_table(wrap=True):
    t = powers() if wrap else np.asarray([[b**e for e in range(11, 21)] for b in range(256)], float)
    return np.ldexp(t.astype(float), -63)


class LM:
    def __init__(self, wrap=True, file="models/language.npz"):
        with np.load(file) as archive:
            if "delta" in archive:
                from compact import unpack_lm

                d = unpack_lm(archive)
            else:
                d = dict(archive)
        q = d["q"]
        g = d["g"]
        blocks = d["block"]
        t = slot_table(wrap)
        a = sum(t[q[:, j]] * gain for j, gain in enumerate(g))
        # Identical bounded mapping in both modes, even for invalid enormous powers.
        c = np.expm1(np.clip(a, 0, 1) * ((d["amp"][:, None].astype(float) / 12) * np.log(2)))
        c[c < 0.50] = 0
        c = np.rint(c)
        # Sparse conditional tables. No count table or uncompressed logits are stored.
        r, i = np.nonzero(c)
        key = (blocks[r] // G) * V + (blocks[r] % G) * 10 + i
        legal = ((blocks[r] % G) * 10 + i) < V
        self.key = key[legal]
        self.val = c[r[legal], i[legal]]
        self.pref, u = np.unique(self.key // V, return_index=True)
        self.total = np.add.reduceat(self.val, u)
        count = self.count(EMPTY * V + EMPTY, np.arange(V))
        self.p = (count + 0.3) / (count.sum() + V * 0.3)
        self.kind = np.full(V, 3, dtype=int)
        self.kind[:6359] = 0
        self.kind[6359:6540] = 1
        from dataset import labels

        for i in range(6359, 6540):
            if ord(labels[i]) >= 0x30A0:
                self.kind[i] = 2

    @staticmethod
    def get(table, value, query):
        idx = np.minimum(np.searchsorted(table, query), len(table) - 1)
        return np.where(table[idx] == query, value[idx], 0.0)

    def count(self, p, c):
        return self.get(self.key, self.val, p * V + c)

    def conditional(self, a, b, c):
        ab = a * V + b
        prior = self.p[c]
        bc = EMPTY * V + b
        bi = (self.count(bc, c) + 8 * prior) / (self.get(self.pref, self.total, bc) + 8)
        tri = (self.count(ab, c) + 4 * bi) / (self.get(self.pref, self.total, ab) + 4)
        return np.log(tri)

    def neighbor(self, context, candidate):
        # context is a matrix with two characters on each side of the unknown.
        a, b, c, d = [t[:, None] for t in context.T]
        z = (
            self.conditional(a, b, candidate)
            + self.conditional(b, candidate, c)
            + self.conditional(candidate, c, d)
        )
        return z - z.max(1, keepdims=True)


def best_path(lm, candidates, visual, lw, prior=0.0):
    # One image per position. A second-order Viterbi search keeps every pair of adjacent candidates.
    ca = np.array([START])
    cb = ca
    value = np.zeros((1, 1))
    history = []
    for cc, vis in zip(candidates + [np.array([END])], visual + [np.array([0.0])]):
        trans = lm.conditional(ca[:, None, None], cb[None, :, None], cc[None, None, :])
        joint = value[:, :, None] + lw * trans
        history.append(joint.argmax(0))
        value = joint.max(0) + vis[None, :] - lw * prior * np.log(lm.p[cc])[None, :]
        ca, cb = cb, cc
    idx = [int(value[:, 0].argmax()), 0]
    for j in range(len(history) - 1, 1, -1):
        idx.insert(0, int(history[j][idx[0], idx[1]]))
    return [int(c[i]) for i, c in zip(idx, candidates)]
