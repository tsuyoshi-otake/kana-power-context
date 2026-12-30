"""Prepare paired test inputs locally. Call from the repository root with PYTHONPATH=src."""

import json
import zipfile
from pathlib import Path
from unicodedata import normalize

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from check_tomoe import SOURCES, image_for, obtain, preprocess, tomoe
from dataset import chars, hira, labels, sample32

out = Path("cache/refined")
out.mkdir(exist_ok=True, parents=True)


def save(name, rows, expected):
    truth, big = zip(*rows)
    assert len(truth) == expected
    data = np.stack(big)
    assert data.shape == (expected, 64, 64) and data.dtype == np.uint8
    assert np.all(data.max((1, 2)) > 0)
    data.tofile(out / (name + ".x"))
    np.stack([sample32(a) for a in data]).tofile(out / (name + ".small"))
    (out / (name + ".json")).write_text(json.dumps(list(map(int, truth))))
    print(name, len(truth), flush=True)


def printed():
    glyphs = list(chars)
    for ch in chars:
        for accent in ("\u3099", "\u309a"):
            c = normalize("NFC", ch + accent)
            if c in labels and c not in glyphs:
                glyphs.append(c)
    print("Print classes per font", len(glyphs))
    for face in ("Sans", "Serif"):
        for weight in ("Regular", "Bold"):
            font = ImageFont.truetype(
                f"/usr/share/fonts/opentype/noto/Noto{face}CJK-{weight}.ttc",
                84,
                index=0,
            )
            for c in glyphs:
                image = Image.new("L", (144, 144), 255)
                ImageDraw.Draw(image).text((72, 72), c, fill=0, font=font, anchor="mm")
                yield labels.index(c), preprocess(image)


def fresh(additional=False):
    SOURCES["farukece.zip"] = (
        "https://www.kaggle.com/api/v1/datasets/download/farukece/handwritten-japanese-hiragana-characters",
        "58ed1da6df0bb109cd6d6ae75cffb20728ddc86881b8c8a656671a14c6a1b99e",
    )
    stems = [
        "aa",
        "ii",
        "uu",
        "ee",
        "oo",
        "ka",
        "ki",
        "ku",
        "ke",
        "ko",
        "sa",
        "shi",
        "su",
        "se",
        "so",
        "ta",
        "chi",
        "tsu",
        "te",
        "to",
        "na",
        "ni",
        "nu",
        "ne",
        "no",
        "ha",
        "hi",
        "fu",
        "he",
        "ho",
        "ma",
        "mi",
        "mu",
        "me",
        "mo",
        "ya",
        "yu",
        "yo",
        "ra",
        "ri",
        "ru",
        "re",
        "ro",
        "wa",
        "wo",
        "nn",
    ]
    with zipfile.ZipFile(obtain(out, "farukece.zip")) as z:
        for c, stem in zip(hira, stems, strict=True):
            for i in range(1, 101):
                if ((i - 1) % 5 != 0) != additional:
                    continue
                with z.open(f"{stem}/{stem}{i:03}.jpg") as p, Image.open(p) as image:
                    yield labels.index(c), preprocess(image)


def folds(x):
    import torch

    import single
    from slim import calibration_images

    torch.set_num_threads(2)
    fonts = np.stack([sample32(a) for a in calibration_images()[:256]])
    manifest = {}
    single.OUT = out / "folds"
    single.OUT.mkdir(exist_ok=True)
    with torch.no_grad():
        for f in range(5):
            available = x[np.arange(len(x)) % 20 // 4 != f]
            idx = np.random.default_rng(135).permutation(len(available))[:256]
            samples = torch.from_numpy(np.concatenate([available[idx], fonts])[:, None])
            samples = (
                samples.float().div(255).contiguous(memory_format=torch.channels_last)
            )
            for k in ("fold" + str(f), "hi_" + str(f)):
                manifest[k] = single.save(k, single.auxiliary(k, samples))
    (single.OUT / "manifest.json").write_text(json.dumps(manifest))


def prepare():
    for name, n in (("omni", 1820), ("outside", 1000)):
        with np.load("cache/" + name + ".npz") as data:
            save(name, zip(data["y"], data["x"], strict=True), n)
            if name == "omni":
                folds(data["small"])
    save(
        "tomoe",
        (
            (labels.index(c), preprocess(image_for(s, 10)))
            for _, c, s in tomoe(obtain(out, "tomoe.zip"))
            if c in labels[:-1]
        ),
        3035,
    )
    save("fresh", fresh(), 920)
    save("extra", fresh(True), 3680)
    renders = list(printed())
    save("printed", renders, len(renders))


if __name__ == "__main__":
    prepare()
