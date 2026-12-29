"""Independent handwritten and typeset glyphs, synthesized into variable-pitch lines."""

import hashlib
import io
import json
import random
import string
import sys
import time
import unicodedata
import zipfile
from pathlib import Path
from random import choice as C
from random import random as R
from random import uniform as U

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path("cache/hand-ctc")
LATIN = (
    string.digits + string.ascii_uppercase + string.ascii_lowercase + "+-×=/()%:±πμλσ"
)
HIRA = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん"
FULL = HIRA + "がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽっゃゅょ"
KATA = "".join(chr(ord(c) + 96) for c in FULL) + "ァィゥェォヴー"
HAN = "一二三四五六七八九十百千万上下左右大小日月火水木金土山川田人中口目手足力入出子女男生学年本文気天円見白赤青早雨花犬王正玉糸名立男女先会分方時今明間前後長高新何行社同言思心回以用動部度化数定多少外内図点近空有的行現自地計体理成体工作全電車書知来最無結果大小年期間必要使関方法重合上下国東西北南対米通質量発同強弱場"
HAN = "".join(dict.fromkeys(HAN))
MARK = "。、.・"
ALPHABET = "_□" + LATIN + MARK + FULL + KATA + HAN
assert len(ALPHABET) == len(set(ALPHABET))
# Two rows of high-resolution pixels per input sample.
W, H = 320, 64
T = W // 8


def trim(im):
    return im.crop(im.getbbox())


def inputs():
    labels = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text())
    fonts = []
    for f in json.loads(Path(__file__).with_name("hand-latin-fonts.json").read_text())[
        :4
    ]:
        path = next(
            p
            for p in Path("cache").rglob(f["name"])
            if hashlib.sha256(p.read_bytes()).hexdigest() == f["sha256"]
        )
        ft = ImageFont.truetype(str(path), 56)

        def render(c, ft=ft):
            mask = ft.getmask(c, "L")
            return trim(Image.frombytes("L", mask.size, bytes(mask)))

        fonts.append({k: render(k) for k in FULL + KATA + HAN + "".join(labels[:2450])})
    omni = Path("data/images_background.zip")
    assert (
        hashlib.sha256(omni.read_bytes()).hexdigest()
        == "ad41ab679c8b5d90b271ef46be6987cc81211774a695c29dcc5367b2b26ee640"
    )
    hands = {}
    with zipfile.ZipFile(omni) as z:
        for s, ids in [
            ("hiragana", list(range(1, 45)) + [47, 48]),
            ("katakana", list(range(1, 9)) + [None] + list(range(9, 44)) + [46, 47]),
        ]:
            for c, i in zip(HIRA, ids, strict=True):
                if not i:
                    continue
                key = c if s == "hiragana" else chr(ord(c) + 96)
                prefix = f"images_background/Japanese_({s})/character{i:02}/"
                group = [
                    trim(
                        Image.open(io.BytesIO(z.read(p)))
                        .convert("L")
                        .point(lambda j: 255 - j)
                    )
                    for p in sorted(z.namelist())
                    if p.startswith(prefix) and p.endswith(".png")
                ]
                assert len(group) == 20
                hands[key] = group
    glyph = np.load("cache/hand-strip/glyphs.npz")
    x, y = glyph["X"][:93000], glyph["Y"][:93000]
    latin = {}
    for k, c in enumerate(LATIN):
        latin[c] = [
            (
                Image.fromarray(np.rint(x[i, :256] * 255).astype("u1").reshape(16, 16)),
                float(x[i, 256]),
            )
            for i in np.flatnonzero(y == k)
        ]
    return fonts, hands, latin, [c for c in labels[:2450] if c not in HAN]


def voiced(im, which):
    im = im.resize(
        (
            max(1, round(im.width * 60 / max(im.size))),
            max(1, round(im.height * 60 / max(im.size))),
        )
    )
    z = Image.new("L", (im.width + 12, im.height + 9))
    z.paste(im, (0, 9))
    d = ImageDraw.Draw(z)
    x = z.width - 16
    if which == "゚":
        d.ellipse((x, 0, x + 12, 12), outline=255, width=3)
    else:
        for j in (0, 7):
            y = round(U(0, 4))
            d.line(
                (x + j, y, x + j + round(U(2, 6)), y + round(U(5, 11))),
                255,
                width=round(U(2, 4)),
            )
    return trim(z)


def sample(fonts, hands, latin, other):
    page = C([0, 0, 0, 0, 1, 1, 1, 2, 2, 3])
    font = fonts[page]
    mode = C([0, 1, 1, 2, 2, 3, 4, 5])
    base = U(37, 53)
    shear = U(-0.13, 0.18)
    gap = U(0.04, 0.26)
    stretch = U(0.77, 1.13)
    writing = U(0.28, 0.88)
    jitter = U(0.03, 0.135)
    y0 = H / 2 + U(-4, 4)
    sl = U(-0.024, 0.024)
    rel = U(0.66, 1.05)
    width = U(0.07, 0.17)
    canvas = Image.new("L", (W, H))
    left = random.randint(0, 12)
    targets = []
    while left < W - 14:
        if R() < 0.35:
            mode = C([0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 4, 5])
        if R() < 0.059:
            c = C("。、.、。・")
        elif mode == 0:
            c = C(HAN if R() < 0.51 else other)
        elif mode == 1:
            c = C(FULL + HIRA + "のをがてとのにたではし")
        elif mode == 2:
            c = C(KATA + "ーーーイアトンルスタツッ")
        elif mode == 3:
            c = C(string.digits * 3 + "..%×+=/-")
        elif mode == 4:
            c = C(string.ascii_uppercase + LATIN[62:])
        else:
            c = C(string.ascii_lowercase + LATIN[62:])
        pos = y0 + (left - W / 2) * sl + base * U(-jitter, jitter)
        height = base * U(0.8, 1.09)
        if c in MARK:
            h = random.randint(4, 11)
            w = h if c != "、" else int(h * 0.85)
            im = Image.new("L", (w, h))
            d = ImageDraw.Draw(im)
            if c == "、":
                d.line((1, 0, w - 1, h - 1), 255, width=round(w * 0.52))
            else:
                d.ellipse(
                    (0, 0, w - 1, h - 1),
                    outline=255,
                    width=round(w * U(0.14, 0.31)) if c == "。" else w,
                )
            if c != "・":
                pos += base * U(0.25, 0.48)
        elif c in latin:
            im, aspect = C(latin[c])
            height *= rel
            if c in "acemnorsuvwxz":
                height *= U(0.58, 0.9)
            if c in "=-+":
                height *= 0.8 / max(aspect, 1)
            if c in "gjpqy":
                pos += base * 0.13
            pos += (base - height) * U(-0.12, 0.5)
            h = max(3, round(height))
            w = max(
                3, round(min(1.36 * base, height * aspect * stretch * U(0.91, 1.22)))
            )
            im = im.resize((w, h), Image.Resampling.BILINEAR)
        elif c == "ー" or (c in "一二三" and R() < 0.59):
            w = round(height * stretch)
            stroke = max(1, round(height * width * 0.64))
            count = 1 if c in "一ー" else 2 if c == "二" else 3
            h = round(5 + stroke + (count - 1) * U(9, 16))
            im = Image.new("L", (w, h))
            for i in range(count):
                y = (h - 6) * i / max(1, count - 1) + 2
                ImageDraw.Draw(im).line((0, y, w - 1, y + U(-3, 3)), 255, width=stroke)
        else:
            basechar, *mark = unicodedata.normalize("NFD", c)
            if basechar in hands and R() < writing:
                im = C(hands[basechar])
                if mark:
                    im = voiced(im, mark[0])
            else:
                im = font[c]
            if c in "っゃゅょァィゥェォッャュョ":
                height *= U(0.51, 0.81)
                pos += base * U(0.08, 0.23)
            elif c in FULL + KATA:
                height *= U(0.76, 1)
            h = max(4, round(height * im.height / max(im.size)))
            w = max(
                4, round(height * im.width / max(im.size) * stretch * U(0.83, 1.14))
            )
            a = shear + U(-0.14, 0.15)
            b = U(-0.15, 0.12)
            sx, sy = im.width / w, im.height / h
            im = im.transform(
                (w + 18, h + 18),
                Image.Transform.AFFINE,
                (
                    sx,
                    a * sx,
                    -sx * (9 + a * (h / 2 + 9)),
                    b * sy,
                    sy,
                    -sy * (9 + b * (w / 2 + 9)),
                ),
                Image.Resampling.BILINEAR,
            )
            im = trim(im)
            w, h = im.size
        if left + w > W + 1:
            break
        canvas.paste(
            255, (left, round(pos - h / 2), left + w, round(pos - h / 2) + h), im
        )
        targets.append((left, left + w, ALPHABET.index(c) if c in ALPHABET else 1))
        jump = gap + U(-0.095, 0.078)
        if R() < 0.07:
            jump += U(0.1, 0.33)
        left += w + max(
            -min(5, w // 4), round(base * jump * (0.65 if c in latin else 1))
        )
    if R() < 0.23:
        canvas = canvas.filter(ImageFilter.MaxFilter(3))
    image = np.asarray(canvas, dtype="f") / 255
    if R() < 0.62:
        image = np.clip((image - U(0.06, 0.51)) * U(2.0, 7.0), 0, 1)
    image = image.reshape(32, 2, W // 2, 2).mean((1, 3))
    image = np.clip(image * U(0.75, 1.37), 0, 1)
    y = np.zeros(T, "i2")
    offsets = np.zeros((T, 3), "f")
    for a, b, k in targets:
        mid = (a + b) / 2
        i = min(T - 1, int(mid / 8))
        if y[i]:
            return sample(fonts, hands, latin, other)
        y[i] = k
        offsets[i] = [(mid - (i + 0.5) * 8) / 8, (b - a) / 48.0, 1.0]
    return np.rint(image * 255).astype("u1"), y, offsets


if __name__ == "__main__":
    ROOT.mkdir(exist_ok=True, parents=True)
    seed = int(sys.argv[1])
    random.seed(71713 + seed)
    pool = inputs()
    start = time.monotonic()
    a = []
    for j in range(int(sys.argv[2])):
        a.append(sample(*pool))
        if not (j + 1) % 2000:
            print(seed, j + 1, round(time.monotonic() - start, 1), flush=True)
    x, y, z = map(np.stack, zip(*a))
    np.savez(ROOT / f"ctc{seed}.npz", x=x, y=y, z=z)
