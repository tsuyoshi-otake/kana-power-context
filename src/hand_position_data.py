"""Make training lines from independent handwriting and font glyphs. No JaWildText input."""

import hashlib
import io
import json
import random
import sys
import zipfile
from pathlib import Path
from random import choice
from random import uniform as u
from time import perf_counter

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path("cache/hand-position")
N = 192
W = 4 * N
H = 96


def render(font, c):
    m = font.getmask(c, "L")
    im = Image.frombytes("L", m.size, bytes(m))
    return im.crop(im.getbbox())


def glyphs():
    labels = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text())
    fs = [
        "ZenKurenaido-Regular.ttf",
        "ZenMaruGothic-Regular.ttf",
        "HinaMincho-Regular.ttf",
    ]
    expected = [
        "58b8d930d9fc10c8a5810c085bae378dacb98d0779073ee6d53d919f19ee6a4f",
        "a0c0b53543e0993ae2225e629c833f3d51495ad31720694ff112ce4ce11111ef",
        "8395fafa0c2721b4b5c274031e1336fea0f703d908b175ee21f8ba2f1ad566a0",
    ]
    if (
        hashlib.sha256(Path("data/images_background.zip").read_bytes()).hexdigest()
        != "ad41ab679c8b5d90b271ef46be6987cc81211774a695c29dcc5367b2b26ee640"
    ):
        raise ValueError("Unexpected Omniglot archive")
    jp = []
    for f, digest in zip(fs, expected, strict=True):
        if hashlib.sha256(Path("cache/" + f).read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unexpected font version for {f}")
        font = ImageFont.truetype("cache/" + f, 64)
        print(
            f, hashlib.sha256(Path("cache/" + f).read_bytes()).hexdigest(), flush=True
        )
        pool = []
        for seg in [
            labels[:2850],
            labels[6355:6440],
            labels[6440:6530],
            "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
        ]:
            pool.append([render(font, c) for c in seg])
        jp.append(pool)
    hands = [[], [], []]
    with zipfile.ZipFile("data/images_background.zip") as z:
        for f in sorted(z.namelist()):
            if not f.endswith(".png") or f.startswith("__"):
                continue
            kind = (
                0
                if "/Japanese_(hiragana)/" in f
                else 1
                if "/Japanese_(katakana)/" in f
                else 2
                if "/Latin/" in f
                else -1
            )
            if kind < 0:
                continue
            im = Image.open(io.BytesIO(z.read(f))).convert("L").point(lambda x: 255 - x)
            if im.getbbox():
                hands[kind].append(im.crop(im.getbbox()))
    print(list(map(len, hands)), flush=True)
    return jp, hands


def sample(jp, hands):
    v = random.random() < 0.4
    mode = choice([0, 0, 0, 1, 1, 1, 1, 2])
    hand = random.random()
    stretch = u(0.71, 1.23) if not v else u(0.81, 1.22)
    side = u(50, 74)
    gap = u(0.012, 0.285)
    axis_jitter = u(0.015, 0.132)
    tilt = u(-0.14, 0.19)
    density = u(0.12, 0.45)
    block = choice(jp)
    slat = random.random() * 0.48 if not v else 0.025
    pen = random.random()
    start = random.randrange(-38, 30)
    raster = Image.new("L", (W, H))
    pos = []
    yoffset = u(-7, 7)
    while start < W + 14:
        if random.random() < 0.39:
            mode = 3 if random.random() < slat else choice([0, 0, 1, 1, 2, 2])
        cat = 4 if random.random() < 0.064 and mode != 3 else mode
        if cat == 4:
            d = round(u(7, 16))
            im = Image.new("L", (d, d))
            penstop = ImageDraw.Draw(im)
            if random.random() < 0.46:
                penstop.ellipse(
                    (0, 0, d - 1, d - 1), outline=255, width=random.choice([2, 3])
                )
            else:
                penstop.line(
                    (0.28 * d, 0.12 * d, 0.61 * d, 0.82 * d), 255, width=round(d * 0.4)
                )
        else:
            im = (
                choice(hands[cat - 1])
                if cat > 0 and hands[cat - 1] and random.random() < hand * 0.74
                else choice(block[cat])
            )
            if not im.width or not im.height:
                continue
            scale = side * u(0.83, 1.14) * [1.02, 0.92, 0.91, 0.79][cat] / max(im.size)
            sw = max(
                4, round(im.width * scale * u(0.83, 1.12) * (stretch if not v else 1))
            )
            sh = max(
                4, round(im.height * scale * u(0.86, 1.14) * (stretch if v else 1))
            )
            a = tilt + u(-0.165, 0.155)
            b = u(-0.135, 0.135)
            m, n = im.width / sw, im.height / sh
            im = im.transform(
                (sw + 24, sh + 24),
                Image.Transform.AFFINE,
                (
                    m,
                    a * m,
                    -m * (12 + a * (sh * 0.5 + 12)),
                    b * n,
                    n,
                    -n * (12 + b * (sw * 0.5 + 12)),
                ),
                Image.Resampling.BILINEAR,
            )
            im = im.crop(im.getbbox())
        if v:
            im = im.transpose(Image.Transpose.TRANSPOSE)
        mid = 48 + yoffset + u(-1, 1) * axis_jitter * side
        if cat == 4:
            mid += u(0.28, 0.43) * side
        if cat == 3:
            mid += u(0.01, 0.11) * side
        y = round(mid - im.height * 0.5)
        raster.paste(255, (start, y, start + im.width, y + im.height), im)
        end = start + im.width
        pos.append((start, end, cat))
        white = gap * u(0.53, 1.46) + u(-0.071, 0.065)
        if cat == 3:
            white *= 0.73
        if random.random() < 0.085:
            white += u(0.15, 0.49)
        start = end + max(-min(5, im.width // 2), round(white * side))
    if pen < 0.44:
        raster = raster.filter(ImageFilter.MaxFilter(3))
    img = (np.asarray(raster) > density * 255).astype("f")
    # Pixel-area means and fraction of occupied columns.
    x = img.reshape(24, 4, N, 4).mean((1, 3))
    filled = img.max(0).reshape(N, 4).mean(1)
    inp = np.concatenate((x, filled[None], np.full((1, N), int(v), "f")))
    # Separation, envelope, centre and script of each position.
    starts, ends, cats = np.array(pos).T
    cuts = np.r_[starts[0] - 1, (starts[1:] + ends[:-1]) * 0.5, ends[-1] + 1]
    cols = np.arange(2, W, 4)
    owner = np.searchsorted(cuts[1:-1], cols)
    margins = np.minimum(np.abs(cols - cuts[owner]), np.abs(cols - cuts[owner + 1]))
    left = starts[owner]
    right = ends[owner]
    span = np.maximum(4, right - left)
    centre = (left + right) * 0.5
    sep = np.exp(-0.5 * (margins / 4.8) ** 2)
    center = np.exp(-0.5 * ((cols - centre) / np.clip(0.22 * span, 4, 15)) ** 2)
    mask = (cols >= left - 1) & (cols <= right + 1)
    y = np.stack((sep, center, mask, *[(cats[owner] == c) & mask for c in range(5)]))
    return inp, y.astype("f")


if __name__ == "__main__":
    ROOT.mkdir(parents=True, exist_ok=True)
    seed = int(sys.argv[1])
    random.seed(520281 + seed)
    pool = glyphs()
    rows = []
    t = perf_counter()
    for i in range(int(sys.argv[2])):
        rows.append(sample(*pool))
        if not (i + 1) % 1000:
            print(seed, i + 1, round(perf_counter() - t, 2), flush=True)
    x, y = map(np.stack, zip(*rows))
    np.savez(
        ROOT / f"synth{seed}.npz",
        x=np.rint(x * 16).astype("u1"),
        y=np.rint(y * 255).astype("u1"),
    )
