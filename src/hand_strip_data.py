"""Compose independent, labelled strips from the original Latin model's training glyphs."""

import random
import string
import sys
from pathlib import Path

import numpy as np
from PIL import Image

root = Path("cache/hand-strip")
v = np.load(root / "glyphs.npz")
x, y = v["X"][:93000], v["Y"][:93000]
ch = (
    string.digits
    + string.ascii_uppercase
    + string.ascii_lowercase
    + "+-×=/()%:±πμλσ?.、"
)
assert len(ch) == 79
idx = {c: list(np.where(y == k)[0]) for k, c in enumerate(ch)}
pics = (x[:, :256] * 255).round().astype("uint8").reshape(-1, 16, 16)
C = random.choice
U = random.uniform
R = random.random
n = 120


def make():
    row = Image.new("L", (n, 24))
    p = U(-10, 4)
    tall = U(14, 19)
    wide = U(0.84, 1.24)
    gap = U(0.04, 0.23)
    offset = U(-2, 2)
    sl = U(-0.024, 0.024)
    ink = U(0.56, 1.13)
    mode = C([0, 0, 0, 0, 1, 2, 3, 4])
    lat = U(0.63, 1.02)
    chars = []
    while p < n:
        if R() < 0.33:
            mode = C([0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 4])
        if mode == 0:
            c = "?" if R() < 0.93 else "、"
        elif mode == 1:
            c = C(ch[:10] + "..%") if R() < 0.93 else C("+-=/×()")
        elif mode == 2:
            c = C(ch[10:36])
        elif mode == 3:
            c = C(ch[36:62])
        else:
            c = C(ch[:76] + ch[62:76])
        mid = 12 + offset + sl * (p - n * 0.5) + U(-1.25, 1.25)
        h = tall * U(0.82, 1.10)
        if c in ".、":
            w = U(1, 3.4)
            h = w * (1.35 if c == "、" else 1)
            mid += tall * U(0.23, 0.47)
            pic = Image.new("L", (1, 1), int(U(140, 255)))
        else:
            j = C(idx[c])
            aspect = x[j, 256]
            if c == "?":
                h /= max(1, aspect)
            else:
                h *= lat
                if c in "acemnorsuvwxz":
                    h *= U(0.63, 0.94)
                if c in "=-+":
                    h *= 0.82 / max(1, aspect)
                if c in "gjpqy":
                    mid += 0.18 * tall
                mid += U(-0.04, 0.38) * (tall - h)
            w = max(1.18, wide * h * aspect)
            pic = Image.fromarray(pics[j])
        left = round(p)
        right = max(left + 1, round(p + w))
        top = round(mid - h * 0.5)
        stamp = pic.resize((right - left, max(1, round(h))), Image.Resampling.BILINEAR)
        row.paste(stamp, (left, top))
        chars.append((left, right, ch.index(c)))
        p = right + max(0.05, (gap + U(-0.085, 0.092)) * tall * (0.7 if mode else 1))
        if R() < 0.04:
            p += U(2, 6)
    a = np.array(row, dtype=np.float32) / 255
    a = np.clip(a * ink, 0, 1)
    if R() < 0.48:
        a = np.clip((a - U(0.02, 0.21)) * U(1.3, 2.9), 0, 1)
    centres = np.zeros(n)
    truth = np.full(n, 79, dtype="uint8")
    for lo, hi, id in chars:
        k = max(0, lo)
        u = min(n, hi)
        if u <= k:
            continue
        truth[k:u] = id
        centres[k:u] = np.exp(
            -0.5
            * ((np.arange(k, u) + 0.5 - (lo + hi) / 2) / max(0.67, 0.19 * (hi - lo)))
            ** 2
        )
    return (
        np.rint(a * 255).astype("uint8"),
        truth,
        np.rint(centres * 255).astype("uint8"),
    )


seed = int(sys.argv[1])
random.seed(901217 + seed)
X, Y, Z = map(np.stack, zip(*(make() for _ in range(6000))))
np.savez(root / f"rows{seed}.npz", X=X, Y=Y, Z=Z)
print(seed, len(X))
