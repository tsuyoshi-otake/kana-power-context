"""Export independent glyph sets as uint8 rasters for the two Wasm readers."""

from pathlib import Path
import json
import numpy as np
from dataset import labels, sample32, test
from check_tomoe import tomoe, preprocess, image_for, obtain
from samples import save, noto
from fonts import render

FONT = Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc")


def prepare():
    cache = Path("cache")
    dst = cache / "glyphs"
    dst.mkdir(parents=True, exist_ok=True)
    lookup = {c: i for i, c in enumerate(labels[:-1])}
    if not (cache / "outside.npz").exists():
        test()
    if not (cache / "tomoe.npz").exists():
        strokes = tomoe(obtain(Path("data"), "tomoe.zip"))
        save(cache, "tomoe", (
            (i, c, preprocess(image_for(s, 10))) for i, c, s in strokes if c in lookup
        ), lookup)
    if not (cache / "noto.npz").exists():
        save(cache, "noto", noto(FONT, labels), lookup)
    if not (cache / "notoBold.npz").exists():
        save(cache, "notoBold", noto(FONT.with_name("NotoSansCJK-Bold.ttc"), labels), lookup)
    for name in ("KleeOne", "BIZUDGothic"):
        if not (cache / (name + ".npz")).exists():
            render(name)
    for name in ("outside", "tomoe", "noto", "KleeOne", "BIZUDGothic", "notoBold"):
        with np.load(cache / (name + ".npz")) as samples:
            x, y = samples["x"], samples["y"]
            small = np.stack([sample32(a) for a in x])
            assert x.dtype == small.dtype == np.uint8 and x.shape == (len(y), 64, 64)
            x.tofile(dst / (name + ".x"))
            small.tofile(dst / (name + ".small"))
            (dst / (name + ".json")).write_text(json.dumps(y.tolist()))


if __name__ == "__main__":
    prepare()
