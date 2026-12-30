"""Render two extra kana sets and one separate challenge set for false positives.

From the repository root, with requirements.txt, Noto CJK and Python 3.12:

    python -m pip install --no-deps --target cache/printfonts yomitoku==0.16.2
    PYTHONPATH=src python benchmarks/print/fonts.py

Only the two bundled font files are opened. No YomiToku code or trained models
are used. The fonts can also be supplied separately with --fonts DIRECTORY.

The 146 classes and rasterization match benchmarks/refined/prepare.py. For the
Noto challenge set each block of 80 has 24 small kana, 20 similar kanji and
36 common kanji, in that order. The classes do not overlap the original kana
benchmark. For example, ロ and カ are in the kana set, 口 and 力 are controls.
Keep each result separate from the primary benchmark. Cropping removes most
absolute size information, which can make small kana hard to distinguish.
"""

import argparse
import hashlib
import json
from pathlib import Path
from unicodedata import normalize

import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

from check_tomoe import preprocess
from dataset import chars, labels, sample32

FONTS = {
    "mplus": (
        "MPLUS1p-Medium.ttf",
        "28b2f52a40ae988064810b71d67e127df75a16e08d7df4e192d1006e4075394f",
    ),
    "shippori": (
        "ShipporiMinchoB1-Bold.ttf",
        "d20f3981afb8bceda5fdf8f0fb29ba51eb21518644612ccd8a183e5bd433e25a",
    ),
}

SMALL = "ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ"
SIMILAR = "工力二口夕卜八十才入大一三上人木五冫匕又"
COMMON = "日月火水金土年時分本会行社東西南北山川学校生先私名住所電話番号受付納品書"


def kana():
    glyphs = list(chars)
    for ch in chars:
        for accent in ("\u3099", "\u309a"):
            c = normalize("NFC", ch + accent)
            if c in labels and c not in glyphs:
                glyphs.append(c)
    assert len(glyphs) == 146
    return glyphs


def render(path, glyphs, size):
    with TTFont(path, fontNumber=0, lazy=True) as face:
        cmap = face.getBestCmap()
        missing = [c for c in glyphs if not cmap.get(ord(c))]
        if missing:
            raise ValueError(f"Unsupported glyphs in {path.name}: {missing}")
    font = ImageFont.truetype(str(path), size, index=0)
    for c in glyphs:
        image = Image.new("L", (144, 144), 255)
        ImageDraw.Draw(image).text((72, 72), c, fill=0, font=font, anchor="mm")
        yield labels.index(c), preprocess(image)


def save(out, name, paths, glyphs, size=84):
    frames = (row for path in paths for row in render(path, glyphs, size))
    truth, big = zip(*frames, strict=True)
    data = np.stack(big)
    assert data.shape == (len(glyphs) * len(paths), 64, 64)
    assert data.dtype == np.uint8 and np.all(data.max((1, 2)) > 0)
    data.tofile(out / (name + ".x"))
    np.stack([sample32(a) for a in data]).tofile(out / (name + ".small"))
    (out / (name + ".json")).write_text(json.dumps(truth), encoding="utf-8")
    print(name, len(truth), hashlib.sha256(data).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--fonts", type=Path, default=Path("cache/printfonts/yomitoku/resource")
    )
    parser.add_argument(
        "--noto", type=Path, default=Path("/usr/share/fonts/opentype/noto")
    )
    parser.add_argument("--out", type=Path, default=Path("cache/print"))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    glyphs = kana()
    for name, (filename, digest) in FONTS.items():
        path = args.fonts / filename
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unexpected font version at {path}")
        save(args.out, name, [path], glyphs)
    controls = SMALL + SIMILAR + COMMON
    assert (len(SMALL), len(SIMILAR), len(COMMON)) == (24, 20, 36)
    assert len(set(controls)) == 80 and not set(controls).intersection(glyphs)
    paths = [
        args.noto / f"Noto{face}CJK-{weight}.ttc"
        for face in ("Sans", "Serif")
        for weight in ("Regular", "Bold")
    ]
    save(args.out, "near", paths, controls)
    for size in (48, 67, 112):
        save(args.out, f"size{size}", paths, glyphs, size)


if __name__ == "__main__":
    main()
