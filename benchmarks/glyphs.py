"""Export independent glyph sets as uint8 rasters for the two Wasm readers."""

from pathlib import Path
import argparse
import json
import numpy as np
from dataset import labels, sample32, test
from check_tomoe import SOURCES, tomoe, preprocess, image_for, obtain
from samples import save, noto
from fonts import render
from compare import yomogi

FONT = Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc")


# The last font was added after fixing both the readout and its calibration.
EXTRA = {
    "zenBold": ("ZenKakuGothicNew-Bold", "0081cedabc4921982fcd061f845a005664ac7fb642af2dd34b4007bc63ccd235"),
    "shippori": ("ShipporiMincho-Regular", "769b5269f0f9bc6534b352c0e6bd856a566e03ff788f107191c2d835863570b2"),
    "bizMincho": ("BIZUDMincho-Regular", "468ee6d9b149ca144809e03841bf18740ecf014e055a00da6ecaf1aaf4165af2"),
}


def export(cache, dst, names):
    for name in names:
        with np.load(cache / (name + ".npz")) as samples:
            x, y = samples["x"], samples["y"]
            small = np.stack([sample32(a) for a in x])
            assert x.dtype == small.dtype == np.uint8 and x.shape == (len(y), 64, 64)
            x.tofile(dst / (name + ".x"))
            small.tofile(dst / (name + ".small"))
            (dst / (name + ".json")).write_text(json.dumps(y.tolist()))


def prepare(rough=False):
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
    if rough:
        return export(cache, dst, ("outside", "tomoe"))
    if not (cache / "noto.npz").exists():
        save(cache, "noto", noto(FONT, labels), lookup)
    if not (cache / "notoBold.npz").exists():
        save(cache, "notoBold", noto(FONT.with_name("NotoSansCJK-Bold.ttc"), labels), lookup)
    for name in ("KleeOne", "BIZUDGothic"):
        if not (cache / (name + ".npz")).exists():
            render(name)
    for key, (font, digest) in EXTRA.items():
        if not (cache / (key + ".npz")).exists():
            family = font.split("-")[0].lower()
            file = font + ".ttf"
            SOURCES[file] = (
                f"https://raw.githubusercontent.com/google/fonts/main/ofl/{family}/{file}",
                digest,
            )
            save(cache, key, yomogi(obtain(cache, file), labels), lookup)
    export(cache, dst, ("outside", "tomoe", "noto", "KleeOne", "BIZUDGothic", "notoBold", *EXTRA))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--rough", action="store_true", help="Export only Inoue and Tomoe")
    prepare(parser.parse_args().rough)
