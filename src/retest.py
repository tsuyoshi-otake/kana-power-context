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


def check(tag, print_path, asm, compact=False, write=False):
    folder = Path("models/compact") if compact else Path("models")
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
        variant = "fold" + str(k) if tag == "cv" else "base"
        aux_folder = folder
        if compact:
            from compact import eval_pair

            aux_folder = eval_pair(variant)
        reader = Recognizer(variant, asm=asm, threads=5, folder=folder, aux_folder=aux_folder)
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
    lm = LM(file=folder / "language.npz")
    cl = Cloze(folder=folder)
    r = window(C, Z, lm, cl)
    known = given(c, z, win["text"][:, [0, 1, 2, 3, 5, 6, 7, 8]], lm, cl, LongCloze(folder=folder))
    a = np.arange(len(c))
    pred = {"image": c[:, 0], "joint": c[a, r.argmax(1)], "given": c[a, known.argmax(1)]}
    y = omni["y"]
    rows = list(csv.DictReader(open("results/long_" + tag + ".csv", encoding="utf-8-sig")))
    if compact:
        path = Path("results") / ("compact_" + tag + ".csv")
        if write:
            with path.open("w", encoding="utf-8-sig", newline="") as output:
                fields = ["ID", "fold", "sentence_ID", "center_index", "truth", *pred]
                writer = csv.DictWriter(output, fieldnames=fields, lineterminator="\n")
                writer.writeheader()
                for j, row in enumerate(rows):
                    record = {k: row[k] for k in fields[:5]}
                    record.update({k: labels[p[j]] for k, p in pred.items()})
                    writer.writerow(record)
        compact_rows = list(csv.DictReader(path.open(encoding="utf-8-sig")))
        for j, (ref, new) in enumerate(zip(rows, compact_rows, strict=True)):
            assert ref["ID"] == new["ID"] == omni["ids"][j]
            assert ref["truth"] == new["truth"] == labels[y[j]]
            assert ref["sentence_ID"] == new["sentence_ID"] == str(win["ref"][j, 0])
        rows = compact_rows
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
    ap.add_argument("--compact", action="store_true")
    ap.add_argument(
        "--write", action="store_true", help="write compact predictions before comparison"
    )
    args = ap.parse_args()
    SOURCE.mkdir(exist_ok=True)
    if not Path("cache/omni.npz").exists():
        pack("omni", omniglot(obtain(ROOT, "images_background.zip")))
    check(args.group, args.font, args.asm, args.compact, args.write)
