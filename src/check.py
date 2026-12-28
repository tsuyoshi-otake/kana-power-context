"""Offline checks for modular powers, loaded models and the Viterbi search."""

from pathlib import Path
from itertools import product
import numpy as np
import csv, json, argparse, torch
from power import powers, TABLE
from read import Recognizer, window, given
from language import LM, slot_table
from cloze import Cloze
from longer import LongCloze
from sequence import sequence
from textfit import START, END
from lines import line_batch
from dataset import labels


def audit(asm):
    p = np.array(
        [[((b**j + 2**63) % 2**64) - 2**63 for j in range(11, 21)] for b in range(256)], np.int64
    )
    np.testing.assert_array_equal(p, powers())
    np.testing.assert_array_equal(slot_table(True), np.ldexp(p.astype(float), -63))
    assert not np.any(p[64]) and not np.any(p[32, 2:])
    if asm:
        import native

        np.testing.assert_array_equal(p, native.raw)
    rng = np.random.default_rng(410)
    x = (rng.random((3, 64, 64)) > 0.74).astype("u1") * 255
    plain = Recognizer().scores(x)
    assert plain.shape == (3, 6541) and np.isfinite(plain).all()
    if asm:
        np.testing.assert_allclose(plain, Recognizer(asm=True).scores(x), rtol=2e-5, atol=2e-5)
    lm = LM()
    cl = Cloze()
    lo = LongCloze()
    # Compare the optimized decoder to exhaustive enumeration of 3^5 paths.
    C = rng.integers(6359, 6540, size=(1, 5, 3))
    Z = rng.normal(size=C.shape)
    v, path = sequence(lm, list(C.transpose(1, 0, 2)), list(Z.transpose(1, 0, 2)))
    choices = np.array(list(product(range(3), repeat=5)))
    hyp = C[0, np.arange(5), choices]
    scores = Z[0, np.arange(5), choices].sum(1)
    scores -= 0.4 * 0.8 * np.log(lm.p[hyp]).sum(1)
    scores += 0.4 * (np.log(lm.p[hyp[:, 0]]) + lm.conditional(len(lm.p), hyp[:, 0], hyp[:, 1]))
    for j in range(3):
        scores += 0.4 * lm.conditional(*hyp[:, j : j + 3].T)
    np.testing.assert_allclose(
        v[0], [scores[choices[:, 2] == j].max() for j in range(3)], atol=2e-5
    )
    np.testing.assert_array_equal(path[0], hyp[scores.argmax()])
    c = rng.integers(6359, 6540, size=(2, 9, 48))
    z = rng.normal(size=c.shape)
    assert window(c, z, lm, cl).shape == (2, 48)
    assert given(c[:, 4], z[:, 4], c[:, [0, 1, 2, 3, 5, 6, 7, 8], 0], lm, cl, lo).shape == (2, 48)
    for n in [1, 2, 3, 5, 9]:
        assert line_batch(lm, cl, c[:, :n, :10], z[:, :n, :10]).shape == (2, n)
    for key in ["long_cv", "long_base"]:
        rows = list(csv.DictReader(open("results/" + key + ".csv", encoding="utf-8-sig")))
        stat = json.load(open("results/" + key + ".json"))
        assert len(rows) == len(set(t["ID"] for t in rows)) == 1820
        for run in ["original", "image", "joint", "given", "joint_unwrapped"]:
            for s, r in [("hiragana", rows[:920]), ("katakana", rows[920:])]:
                assert sum(t[run] == t["truth"] for t in r) == stat[run][s]["correct"]
    print(
        "OK: 2560 exact integer powers, 6541 scores, exhaustive path check, two 1820-image reports. asm",
        asm,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--asm", action="store_true")
    audit(parser.parse_args().asm)
