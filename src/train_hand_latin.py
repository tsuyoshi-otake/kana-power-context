"""Train an open-set Latin reader, independently of evaluation pages."""

import argparse
import base64
import hashlib
import io
import json
import random
import string
import zipfile
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from torch import nn
from torch.nn import functional as F

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "--fonts",
    nargs="+",
    type=Path,
    required=True,
    help="Directories containing the 30 training fonts, searched recursively by SHA-256",
)
parser.add_argument("--out", type=Path, default=Path("cache/hand-latin"))
parser.add_argument("--omniglot", type=Path, default=Path("data/images_background.zip"))
parser.add_argument(
    "--glyphs-only",
    action="store_true",
    help="Write the input glyphs for the independent mixed-script line experiment and stop",
)
args = parser.parse_args()
OUT = args.out
OUT.mkdir(parents=True, exist_ok=True)


def load_fonts():
    manifest = json.loads(Path(__file__).with_name("hand-latin-fonts.json").read_text())
    known = {
        hashlib.sha256(f.read_bytes()).hexdigest(): f
        for d in args.fonts
        for f in d.rglob("*.ttf")
    }
    missing = [row["name"] for row in manifest if row["sha256"] not in known]
    if missing:
        raise FileNotFoundError("Missing training input(s): " + ", ".join(missing))
    return [ImageFont.truetype(known[row["sha256"]], 68) for row in manifest]


torch.manual_seed(231)
np.random.seed(231)
random.seed(231)
torch.set_num_threads(1)
choice = random.choice
u = random.uniform
chars = (
    string.digits + string.ascii_uppercase + string.ascii_lowercase + "+-×=/()%:±πμλσ?"
)
print(len(chars), chars, flush=True)
# Pen paths, no benchmark glyphs.
paths = {
    "0": [
        "70 30 13 06 0c 1g 3i 6j 9i bg cc c6 b3 91 60",
        "70 32 16 1c 2g 4i 8j bh cg ee e7 b3 90 60",
    ],
    "1": ["40 4j", "05 50 5j", "50 4j;0j 9j"],
    "2": ["04 22 50 80 b2 c4 b7 0i di", "13 31 70 b2 c6 a9 0i 4h 9i ej"],
    "3": ["03 21 60 a1 c3 b6 68 49 89 bc ce bh 8j 3i 0g", "00 c0 59 89 cc ch 8j 3i 0g"],
    "4": ["80 0d ed;90 9j", "40 0c dc;92 9j", "20 1c ec;90 9j"],
    "5": ["b0 10 18 47 97 b9 cd bg 8j 4j 1h", "b0 30 19 58 98 ca cf 9i 3j 0h"],
    "6": [
        "b0 51 25 0a 0e 2h 5j 9i cg db aa 69 2b 0d",
        "80 23 07 0f 2i 5j 9i be ba 99 78 29 0c",
    ],
    "7": ["00 d0 75 4a 3j", "04 00 c0 99 4j", "00 d0 7j;39 c9"],
    "8": ["80 30 12 15 39 bc df bh 8j 4j 1g 1e 4b a6 b3 91 60"],
    "9": [
        "bb 87 38 15 13 41 80 b2 c6 bf 8i 4j",
        "a5 87 49 19 06 13 41 70 a2 c5 cj",
        "b3 88 39 06 12 40 90 b2 c6 bd 8j",
    ],
    "A": ["0j 70 ej;3d bd"],
    "B": ["00 0j;00 70 a2 a5 69 09 89 bc bf ai 8j 0j"],
    "C": ["d3 80 40 13 06 0e 2i 8j eh"],
    "D": ["00 0j;00 80 b2 d6 dd bh 8j 0j"],
    "E": ["d0 00 0j ej;09 b9"],
    "F": ["d0 00 0j;09 b9"],
    "G": ["e3 a0 40 13 08 0d 2h 6j ai eh eb 8b"],
    "H": ["00 0j;e0 ej;0a ea"],
    "I": ["20 2j", "00 c0;60 6j;0j cj"],
    "J": ["90 9e 7i 4j 2i 0g"],
    "K": ["00 0j;e0 0a ej"],
    "L": ["00 0j ej"],
    "M": ["0j 00 7c e0 ej", "0j 20 7g c0 fj"],
    "N": ["0j 00 ej e0"],
    "O": ["70 30 04 0c 1g 3i 6j 9i dg ec e6 d3 91 60"],
    "P": ["00 0j;10 90 c2 c6 a9 09"],
    "Q": ["70 30 04 0c 1g 3i 6j 9i dg ec e6 d3 91 60;9e fk"],
    "R": ["00 0j;00 90 c2 c6 a9 09;69 ej"],
    "S": ["d3 a0 50 12 15 38 bc df bh 8j 4j 1g"],
    "T": ["00 e0;70 7j"],
    "U": ["00 0c 2h 5j ai dh ec e0"],
    "V": ["00 7j e0"],
    "W": ["00 3j 86 cj g0"],
    "X": ["00 ej;e0 0j"],
    "Y": ["00 79 e0;79 7j"],
    "Z": ["00 d0 0j ej"],
    "+": ["09 i9;90 9i"],
    "-": ["00 i0"],
    "×": ["00 ii;0i i0"],
    "=": ["00 i0;08 i8"],
    "/": ["a0 0j"],
    "(": ["50 22 07 0c 2h 5j"],
    ")": ["00 32 57 5c 3h 0j"],
    "%": ["10 04 26 56 82 70 30 01;g0 0j;df ch bi di gh he fb dc be bf"],
    "±": ["07 g7;80 8e;0j gj"],
    "π": ["03 g3;43 4h;c3 dh"],
    "μ": ["46 1i 0l;26 38 3c 6d aa b5 bc ec"],
    "λ": ["00 43 7a ej;7a 1j"],
    "σ": ["b3 64 25 18 1c 4f 8f bc b8 a4 d3 g3"],
}


def pen(c):
    img = Image.new("L", (96, 96))
    draw = ImageDraw.Draw(img)
    w = random.randint(3, 8)
    for line in choice(paths[c]).split(";"):

        def coord(i):
            return 15 + int(i, 36) * 3 + random.gauss(0, 1.8)

        xy = [(coord(p[0]), coord(p[1])) for p in line.split()]
        draw.line(xy, 255, w, joint="curve")
        for x, y in xy:
            r = (w - 1) / 2
            draw.ellipse((x - r, y - r, x + r, y + r), 255)
    return trim(img)


def trim(im):
    return im.crop(im.getbbox())


def maskfont(font, c):
    m = font.getmask(c, "L")
    return trim(
        Image.frombytes("L", m.size, bytes(m)).point(lambda x: 255 * (x >= 100))
    )


def inputs():
    pool = {c: [] for c in chars}
    fonts = load_fonts()
    print(len(fonts), flush=True)
    for c in chars[:-1]:
        for f in fonts:
            x = maskfont(f, c)
            if x.width and x.height and x.tobytes() != maskfont(f, "\u0378").tobytes():
                pool[c].append(x)
    if (
        hashlib.sha256(args.omniglot.read_bytes()).hexdigest()
        != "ad41ab679c8b5d90b271ef46be6987cc81211774a695c29dcc5367b2b26ee640"
    ):
        raise ValueError("Omniglot images_background.zip input mismatch")
    with zipfile.ZipFile(args.omniglot) as z:
        for name in z.namelist():
            if not name.endswith(".png") or name.startswith("__"):
                continue
            if "/Latin/" in name:
                c = string.ascii_lowercase[int(name.split("/")[-2][-2:]) - 1]
            elif "/Japanese_" in name:
                c = "?"
            else:
                continue
            pool[c].append(
                trim(
                    Image.open(io.BytesIO(z.read(name)))
                    .convert("L")
                    .point(lambda x: 255 - x)
                )
            )
    for _ in range(2800):
        c = chr(random.randint(0x4E00, 0x9FA5))
        im = maskfont(choice(fonts[:3]), c)
        if im.width > 7 and im.height > 7:
            pool["?"].append(im)
    return pool


def distort(im, neg):
    if neg and random.random() < 0.42 and im.width > 8:
        x = int(u(0, 0.42) * im.width)
        im = trim(im.crop((x, 0, random.randint(x + 4, im.width), im.height)))
    if not im.getbbox():
        return None
    # Random slant, rotation and anisotropic stretching
    a = u(-0.24, 0.26)
    b = u(-0.14, 0.14)
    m, n = im.size
    x = abs(a * n)
    y = abs(b * m)
    w, h = int(m + x + 4), int(n + y + 4)
    im = im.transform(
        (w, h),
        Image.Transform.AFFINE,
        (1, a, (m - w - a * h) / 2, b, 1, (n - h - b * w) / 2),
        Image.Resampling.NEAREST,
    )
    if random.random() < 0.37:
        im = im.filter(ImageFilter.MaxFilter(choice([3, 3, 5])))
    elif random.random() < 0.28:
        im = im.filter(ImageFilter.MinFilter(3))
    if not im.getbbox():
        return None
    im = trim(im)
    w, h = im.size
    H = random.randint(20, 49)
    W = max(2, round(w / h * H * u(0.67, 1.16)))
    threshold = u(54, 167)
    x = im.resize((min(115, W), H), Image.Resampling.BILINEAR).point(
        lambda x: 255 * (x >= threshold)
    )
    if x.getbbox() is None:
        return None
    return trim(x)


def examples(N):
    pool = inputs()
    X = np.empty((N, 258), "f")
    Y = np.empty(N, "int64")
    for i in range(N):
        c = choice(chars[:-1] + string.digits * 2 + "?" * 49)
        z = None
        while z is None:
            im = pen(c) if c in paths and random.random() < 0.64 else choice(pool[c])
            z = distort(im, c == "?")
        x = (
            np.asarray(z.resize((16, 16), Image.Resampling.BOX), dtype="f").reshape(-1)
            / 255
        )
        X[i, :256] = x
        X[i, 256] = min(2, z.width / z.height)
        X[i, 257] = x.mean()
        Y[i] = chars.index(c)
        if i % 20000 == 0:
            print(i, flush=True)
    return X, Y


X, Y = examples(96000)
if args.glyphs_only:
    np.savez(OUT / "glyphs.npz", X=X, Y=Y)
    raise SystemExit(0)


def features(x):
    u = x[:, :256].reshape(-1, 1, 16, 16)
    g = F.pad(u, (1, 1, 1, 1))
    dx = g[:, :, 1:-1, 2:] - g[:, :, 1:-1, :-2]
    dy = g[:, :, 2:, 1:-1] - g[:, :, :-2, 1:-1]
    t = (dx + dy) * 0.7071
    r = (dx - dy) * 0.7071
    v = F.avg_pool2d(torch.cat([dx, dy, t, r, -dx, -dy, -t, -r], 1).relu(), 4).flatten(
        1
    )
    return torch.cat(
        [
            (x[:, :256] - 0.25),
            3 * (x[:, 256:257] - 0.7),
            6 * (x[:, 257:] - 0.23),
            3 * (v - 0.1),
        ],
        1,
    )


X = torch.from_numpy(X)
X = torch.cat([features(q) for q in X.split(1000)])
Y = torch.from_numpy(Y)
net = nn.Sequential(
    nn.Linear(386, 270),
    nn.ReLU(),
    nn.Dropout(0.15),
    nn.Linear(270, 150),
    nn.ReLU(),
    nn.Dropout(0.12),
    nn.Linear(150, len(chars)),
)
optim = torch.optim.AdamW(net.parameters(), lr=0.004, weight_decay=0.002)
epochs = 18


def encode(a):
    w = a.weight.detach().numpy()
    rows, cols = w.shape
    s = np.sqrt(np.mean(w * w, axis=1)).clip(1e-8)
    vec = (
        np.pad(w / s[:, None], ((0, (-rows) % 10), (0, 0)), mode="wrap")
        .reshape(-1, 10, cols)
        .transpose(0, 2, 1)
        .reshape(-1, 10)
        .copy()
    )
    table = (
        np.power(
            np.arange(256, dtype=np.uint64)[:, None],
            np.arange(11, 21, dtype=np.uint64)[None, :],
        )
        .view(np.int64)
        .astype("f")
        * (2.0**-63)
    ).astype("f")
    gains = []
    codes = []
    for n in range(6):
        g = vec.std() * 1.18
        for _ in range(2):
            t = table * g
            code = np.argmax(vec @ t.T - 0.5 * (t * t).sum(1), axis=1).astype("u1")
            v = table[code]
            g = (vec * v).sum() / max(1e-8, (v * v).sum())
        vec -= v * g
        gains.append(g)
        codes.append(code)
    q = (
        vec.reshape(-1, cols, 10).transpose(0, 2, 1).reshape(-1, cols)[:rows]
        * s[:, None]
    )
    return np.stack(codes).tobytes() + np.array(gains, "f").tobytes() + s.astype(
        "f"
    ).tobytes() + a.bias.detach().numpy().astype("f").tobytes(), torch.from_numpy(w - q)


def save():
    net.eval()
    with torch.no_grad():
        before = net(X[-3000:]).argmax(1)
        bs = b""
        old = []
        for layer in net:
            if isinstance(layer, nn.Linear):
                b, w = encode(layer)
                old.append((layer, layer.weight.clone()))
                layer.weight.copy_(w)
                bs += b
        after = net(X[-3000:]).argmax(1)
        print(
            "packed",
            len(bs),
            (before == Y[-3000:]).float().mean().item(),
            (after == Y[-3000:]).float().mean().item(),
            flush=True,
        )
        for layer, w in old:
            layer.weight.copy_(w)
        if len(bs) != 98080:
            raise ValueError("inconsistent encoded parameter count")
        out = OUT / "hand-latin-data.js"
        out.write_text(
            "export const encoded = '" + base64.b64encode(bs).decode("ascii") + "';\n",
            encoding="ascii",
        )
        print(out, hashlib.sha256(out.read_bytes()).hexdigest())


for epoch in range(epochs):
    net.train()
    if epoch in (8, 13, 16):
        for group in optim.param_groups:
            group["lr"] *= 0.42
    for sel in torch.randperm(len(X) - 3000).split(512):
        v = X[sel]
        y = Y[sel]
        loss = F.cross_entropy(net(v), y)
        optim.zero_grad(set_to_none=True)
        loss.backward()
        optim.step()
    print(epoch, round(float(loss.detach()), 4), flush=True)
    if epoch == epochs - 1:
        save()
