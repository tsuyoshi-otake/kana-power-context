"""Recover the recorded crop set from locally prepared JaWildText pages.

Each row stores only page, line, character and geometry, not image or text.
The original alignment used Recheck 9 outputs from writer-specific folds.
"""

import argparse
import hashlib
import json
from pathlib import Path
from unicodedata import normalize

import numpy as np
from PIL import Image

from check_tomoe import preprocess
from dataset import chars, labels, sample32


def normalize_crop(img, x, y, w, h):
    a = img[max(0, y) : y + h, max(0, x) : x + w]
    levels = np.bincount(a.ravel(), minlength=256)
    lo, hi = np.searchsorted(levels.cumsum(), [a.size * 0.018, a.size * 0.83])
    ink = a < lo + 0.54 * (hi - lo)
    if hi - lo < 26 or not 0.015 < ink.mean() < 0.6:
        raise ValueError("Unexpected contrast in recorded crop")
    return preprocess(Image.fromarray(~ink))


def extract(folder, refs, records, pages):
    last = -1
    for row in records:
        k, i, j, x, y, w, h = map(int, row)
        if k != last:
            assert k in pages
            path = folder / f"images/{k}"
            width, height = json.loads(path.with_suffix(".shape").read_text())
            img = np.memmap(
                path.with_suffix(".gray"), dtype="u1", mode="r", shape=(height, width)
            )
            last = k
        page = refs[k]
        t = normalize("NFKC", page["text"].splitlines()[i])
        c = "".join(t.split())[j]
        crop = normalize_crop(img, x, y, w, h)
        yield (k, i, j, page["writer"], chars.index(c)), crop, sample32(crop)


def digest(x):
    return hashlib.sha256(x).digest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pages", type=Path, default=Path("benchmarks/jawildtext"))
    ap.add_argument("--out", type=Path, default=Path("cache/adapt"))
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    refs = json.loads((args.pages / "ref.json").read_text())
    folds = json.loads((args.pages / "folds.json").read_text())
    writers = [{refs[i]["writer"] for i in pages} for pages in folds]
    assert sum(map(len, writers)) == len(set.union(*writers)) == 51
    seen = set()
    for tag in ("omni", "outside", "tomoe", "fresh", "extra", "printed"):
        a = np.fromfile(f"cache/refined/{tag}.small", "u1").reshape(-1, 32, 32)
        seen.update(map(digest, a))
    with np.load(Path(__file__).with_name("crops.npz")) as boxes:
        for f, pages in enumerate(folds):
            rows = extract(args.pages, refs, boxes[f"part{f}"], set(pages))
            meta, large, small = map(np.stack, zip(*rows, strict=True))
            assert len(meta) == [4459, 4409, 3296, 3444, 3920][f]
            for item in small:
                key = digest(item)
                if key in seen:
                    raise ValueError("Duplicate image in the aligned data")
                seen.add(key)
            if f >= 2:
                np.savez(args.out / f"train{f}.npz", y=meta[:, 4], small=small)
            else:
                tag = "dev" if f else "test"
                idx = np.arange(len(meta))
                if f:
                    idx = np.random.default_rng(541).permutation(idx)[:1200]
                large[idx].tofile(args.out / (tag + ".x"))
                small[idx].tofile(args.out / (tag + ".small"))
                truth = [labels.index(chars[v]) for v in meta[idx, 4]]
                (args.out / (tag + ".json")).write_text(json.dumps(truth))
                np.save(args.out / (tag + "-meta.npy"), meta[idx].astype("i4"))
            print(f, len(writers[f]), len(meta), sum(meta[:, 4] >= 46), flush=True)


if __name__ == "__main__":
    main()
