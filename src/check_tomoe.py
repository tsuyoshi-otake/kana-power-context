"""Download hashed inputs, render Tomoe strokes and preprocess images.
No input labels, writer IDs or stroke metadata are passed to the model.
"""

from pathlib import Path
import argparse, csv, hashlib, json, re, zipfile, urllib.request, io, time
from collections import Counter
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw

HF = "https://huggingface.co/gaiseras/kanjiDNN/resolve/b95bf7365a99d77a111cd068b9a3373e94ec7bfe/"
SOURCES = {
    "v4.onnx": (
        HF + "KanjiDNN_v4.onnx",
        "46f4aa4d32a2c6d7e4eb5f0186cf0eb77cd13f46968ee14bfb81fa6699e091f7",
    ),
    "KanjiDNN_v4_classes.json": (
        HF + "KanjiDNN_v4_classes.json",
        "a3d3fe39b4f49cad42ff26979dfe9550062172765be180c9c74a061ea974d244",
    ),
    "tomoe.zip": (
        "https://codeload.github.com/hiroyuki-komatsu/tomoe_data/zip/refs/heads/main",
        "5a13b9e7b92cac4cf585f48c2083c9d22100730b67a8f1d4e776a7437d66702d",
    ),
    "images_background.zip": (
        "https://raw.githubusercontent.com/brendenlake/omniglot/master/python/images_background.zip",
        "ad41ab679c8b5d90b271ef46be6987cc81211774a695c29dcc5367b2b26ee640",
    ),
}


def obtain(directory, filename):
    url, digest = SOURCES[filename]
    path = directory / filename
    if not path.exists():
        print("Download", filename, flush=True)
        with urllib.request.urlopen(url, timeout=150) as r:
            data = r.read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Source changed " + url)
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError("File hash changed " + str(path))
    return path


def tomoe(path):
    with zipfile.ZipFile(path) as z:
        raw = z.read(next(n for n in z.namelist() if n.endswith("/all.tdic"))).decode("utf-8")
    for idx, part in enumerate(raw.strip().split("\n\n")):
        ch, count, *lines = part.splitlines()
        assert int(count[1:]) == len(lines)
        strokes = []
        for line in lines:
            pts = [(int(x), int(y)) for x, y in re.findall(r"\((-?\d+) (-?\d+)\)", line)]
            assert int(line.split()[0]) == len(pts)
            strokes.append(pts)
        yield idx, ch, strokes


def image_for(strokes, width):
    im = Image.new("L", (352, 352), 255)
    pen = ImageDraw.Draw(im)
    r = width // 2
    for pts in strokes:
        path = [(x + 16, y + 16) for x, y in pts]
        pen.line(path, fill=0, width=width, joint="curve")
        for x, y in [path[0], path[-1]]:
            pen.ellipse((x - r, y - r, x + r - 1, y + r - 1), fill=0)
    return im


def preprocess(im):
    # Binarize at 200. Crop, add a margin, center in a 64-pixel square.
    ink = im.convert("L").point(lambda p: 255 if p < 200 else 0)
    crop = ink.crop(ink.getbbox())
    w, h = crop.size
    m = int(0.1 * max(w, h))
    pad = Image.new("L", (w + 2 * m, h + 2 * m))
    pad.paste(crop, (m, m))
    s = 64 / max(pad.size)
    scaled = pad.resize(tuple(int(d * s) for d in pad.size), Image.Resampling.LANCZOS)
    square = Image.new("L", (64, 64))
    square.paste(scaled, ((64 - scaled.width) // 2, (64 - scaled.height) // 2))
    return np.array(square)


def omniglot(path):
    hira = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん"
    with zipfile.ZipFile(path) as z:
        groups = {}
        for p in sorted(z.namelist()):
            if p.endswith(".png"):
                groups.setdefault(p.rsplit("/", 1)[0], []).append(p)
        for script, mapping in [
            ("hiragana", list(range(1, 45)) + [47, 48]),
            ("katakana", list(range(1, 9)) + [None] + list(range(9, 44)) + [46, 47]),
        ]:
            for h, idx in zip(hira, mapping, strict=True):
                if idx is None:
                    continue
                ch = h if script == "hiragana" else chr(ord(h) + 96)
                paths = groups[f"images_background/Japanese_({script})/character{idx:02d}"]
                assert len(paths) == 20
                for p in paths:
                    yield p, ch, preprocess(Image.open(io.BytesIO(z.read(p))))


def logits(sess, x):
    return np.concatenate(
        [
            sess.run(None, {sess.get_inputs()[0].name: x[i : i + 32, None].astype("f") / 255})[0]
            for i in range(0, len(x), 32)
        ]
    )
