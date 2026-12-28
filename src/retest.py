"""Rebuild the primary nine-character experiment from distributed weights and the fixed window manifest."""

from read import Recognizer, window, given
from dataset import *
from textfit import START, END, UNK
from score import candidates
from joint import window_candidates
from language import LM
from cloze import Cloze
from longer import LongCloze
from samples import noto
import csv, argparse


def check(tag, print_path, asm):
    omni = np.load("cache/omni.npz")
    win = np.load("data/long_test.npz")
    x = omni["x"]
    # Opaque image indices determine the input. Labels are only used below for the comparison.
    who = win["who"]
    assert np.array_equal(who[:, 4], np.arange(1820))
    assert not np.any(np.delete(who, 4, axis=1) == np.arange(1820)[:, None])
    visible = (who >= 0) & (who < 1820)
    assert np.all(((who % 20 // 4) == (np.arange(1820)[:, None] % 20 // 4))[visible])
    index = np.unique(who[who >= 1820]) - 1820
    if print_path:
        ink = np.stack([p for _, _, p in noto(print_path, labels)])[index]
    else:
        ink = np.load("cache/noto.npz")["x"][index]
    c = np.zeros((len(x), 48), int)
    z = np.zeros((len(x), 48), "f")
    tables = []
    for k in range(5 if tag == "cv" else 1):
        reader = Recognizer("fold" + str(k) if tag == "cv" else "base", asm=asm, threads=6)
        ix = np.flatnonzero(np.arange(len(x)) % 20 // 4 == k) if tag == "cv" else np.arange(len(x))
        c[ix], z[ix] = candidates(reader.scores(x[ix]), 48)
        h = np.zeros((6540, 10), int)
        v = np.zeros((6540, 10), "f")
        h[index], v[index] = candidates(reader.scores(ink), 10)
        tables.append((h, v))
        print("images processed", tag, k, len(ix), flush=True)
    C, Z = window_candidates(c, z, win, tables, 10)
    # Confirm that a hidden target label cannot affect the predicted-context path.
    redacted = dict(who=who, text=np.where(who >= 0, -1, win["text"]))
    c2, z2 = window_candidates(c, z, redacted, tables, 10)
    assert np.array_equal(C, c2) and np.array_equal(Z, z2)
    C = np.concatenate([C, np.zeros((*C.shape[:2], 38), int)], 2)
    Z = np.concatenate([Z, np.full((*Z.shape[:2], 38), -np.inf)], 2)
    C[:, 4] = c
    Z[:, 4] = z
    lm = LM()
    cl = Cloze()
    r = window(C, Z, lm, cl)
    known = given(c, z, win["text"][:, [0, 1, 2, 3, 5, 6, 7, 8]], lm, cl, LongCloze())
    a = np.arange(len(c))
    pred = {"image": c[:, 0], "joint": c[a, r.argmax(1)], "given": c[a, known.argmax(1)]}
    y = omni["y"]
    rows = list(csv.DictReader(open("results/long_" + tag + ".csv", encoding="utf-8-sig")))
    for k, p in pred.items():
        mismatch = sum(labels[val] != row[k] for val, row in zip(p, rows, strict=True))
        print(
            k,
            int((p == y)[:920].sum()),
            int((p == y)[920:].sum()),
            "differences",
            mismatch,
            flush=True,
        )
        assert mismatch == 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--font", help="NotoSansCJK-Regular.ttc")
    ap.add_argument("--asm", action="store_true")
    ap.add_argument("--group", choices=["cv", "base"], default="cv")
    args = ap.parse_args()
    SOURCE.mkdir(exist_ok=True)
    if not Path("cache/omni.npz").exists():
        pack("omni", omniglot(obtain(ROOT, "images_background.zip")))
    check(args.group, args.font, args.asm)
