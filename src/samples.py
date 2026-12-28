"""Cache the same Japanese character test sets as the v4 study plus a full-label font check."""

from pathlib import Path
import csv, json, hashlib, zipfile
from check_tomoe import tomoe, preprocess, image_for, omniglot, obtain
from compare import yomogi
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont

labels_path = "KanjiDNN_v4_classes.json"


def noto(path, alphabet):
    path = Path(path)
    print(path, hashlib.sha256(path.read_bytes()).hexdigest(), flush=True)
    f = ImageFont.truetype(str(path), 120, index=0)
    cmap = TTFont(path, fontNumber=0).getBestCmap()
    for j, ch in enumerate(alphabet[:-1]):
        assert ord(ch) in cmap
        im = Image.new("L", (200, 200), 255)
        ImageDraw.Draw(im).text((100, 100), ch, font=f, fill=0, anchor="mm")
        yield j, ch, preprocess(im)


def save(dst, key, rows, lookup):
    ids, letters, x = zip(*rows)
    x = np.stack(x)
    y = np.asarray([lookup[c] for c in letters])
    print(
        key,
        len(x),
        "classes",
        len(set(y)),
        "unique rasters",
        len(set(i.tobytes() for i in x)),
        flush=True,
    )
    assert x.shape[1:] == (64, 64) and np.all(x.max(axis=(1, 2)) > 0)
    np.savez(dst / (key + ".npz"), x=x, y=y, ids=np.asarray(ids))


def prepare(src=Path("data"), dst=Path("cache"), font=None):
    src.mkdir(exist_ok=True)
    dst.mkdir(exist_ok=True)
    alphabet = json.loads(obtain(src, labels_path).read_text("utf8"))
    assert len(set(alphabet)) == 6541 and alphabet[-1] == "REJECT"
    lookup = {c: i for i, c in enumerate(alphabet[:-1])}
    save(
        dst,
        "tomoe",
        (
            (i, c, preprocess(image_for(s, 10)))
            for i, c, s in tomoe(obtain(src, "tomoe.zip"))
            if c in lookup
        ),
        lookup,
    )
    om = list(omniglot(obtain(src, "images_background.zip")))
    save(dst, "hiragana", om[:920], lookup)
    save(dst, "katakana", om[920:], lookup)
    save(dst, "yomogi", yomogi(obtain(src, "Yomogi-Regular.ttf"), alphabet), lookup)
    if font:
        save(dst, "noto", noto(font, alphabet), lookup)
    # Independent negative controls. IDs are not model inputs.
    rows = [("blank", "REJECT", np.zeros((64, 64), np.uint8))]
    for j in range(19):
        # Reproducible noise and pen scribbles, unrelated to the handwriting test.
        rng = np.random.default_rng(7112 + j)
        im = Image.new("L", (160, 160), 255)
        ImageDraw.Draw(im).line([tuple(t) for t in rng.integers(8, 152, (24, 2))], fill=0, width=4)
        rows.append(("scribble%d" % j, "REJECT", preprocess(im)))
    np.savez(
        dst / "reject.npz",
        x=np.stack([t[2] for t in rows]),
        y=np.full(len(rows), 6540),
        ids=[t[0] for t in rows],
    )


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--noto", help="NotoSansCJK-Regular.ttc, Japanese member 0")
    args = ap.parse_args()
    prepare(font=args.noto)
