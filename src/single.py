"""Refit the single-character browser model. Run 'make single' from the root.

Only the four rasterized fonts below supply readout targets. The auxiliary
calibration uses the same training folds as each corresponding source model.
The original archives and the page reader's parameters stay untouched.
"""

import hashlib
import json
from pathlib import Path

import numpy as np
import onnx
import torch
from torch.nn import functional as fn

from cache_net import logits, make_session, split
from check_tomoe import obtain, omniglot
from compare import yomogi
from dataset import ROOT, labels, pack, sample32
from net import net
from power import TABLE, decode, nearest as nearest_seed
from rebuild_base import head, update
from second import alt
from slim import FONT, EARLY, backbone, beam, calibration_images, moments, noto
from web_manifest import describe

OUT = Path("cache/single")
BANDS = {
    "features.2.0": (5, 4, 2, 4, 2, 1, 2, 1, 0),
    "features.2.3": (4, 3, 2, 3, 2, 1, 2, 1, 0),
    "features.3.0": (4, 3, 1, 3, 1, 0, 1, 0, 0),
    "features.3.3": (3, 2, 1, 2, 1, 0, 1, 0, 0),
    "features.4.0": (3, 2, 0, 2, 1, 0, 0, 0, 0),
    "features.4.3": (3, 2, 0, 2, 0, 0, 0, 0, 0),
}


def palettes():
    """Choose 64 sets solely from the geometry of printable signed powers.

    Prefer low mean, an isotropic second moment and similar vector lengths.
    A swap changes the sum of these features and two length penalties.
    """
    printable = np.arange(32, 127, dtype="u1")
    v = TABLE[printable].astype("d")
    moments = np.einsum("ij,ik->ijk", v, v).reshape(len(v), 100)
    features = np.column_stack([1.8 * v, moments - 0.325 * np.eye(10).ravel()])
    penalty = (np.linalg.norm(v, axis=1) - 1.8) ** 2
    rng = np.random.default_rng(137)
    sets = []
    for _ in range(64):
        order = rng.permutation(len(v))
        used, other = order[:12], order[12:]
        for _ in range(80):
            total = features[used].sum(0)
            left = total - features[used]
            right = features[other]
            change = (
                (left * left).sum(1)[:, None] + (right * right).sum(1)
                + 2 * left @ right.T + penalty[other] - penalty[used, None]
                - np.sum(total * total)
            )
            i, j = np.unravel_index(change.argmin(), change.shape)
            if change[i, j] > -1e-7:
                break
            used[i], other[j] = other[j], used[i]
        sets.append(printable[used])
    return np.stack(sets)


def fit_data(reference, graph):
    path = FONT.with_name("NotoSerifCJK-Regular.ttc")
    digest = "5d9c31a059600193c9d7968a998bde886ccdc77e934006ad243b41794c496a7d"
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError("Check the Noto Serif CJK Regular font revision")
    # backbone() already verified and loaded all three Google Fonts for calibration.
    streams = [noto(path, labels)] + [
        yomogi(obtain(Path("cache"), font + "-Regular.ttf"), labels)
        for font in ("HinaMincho", "ZenKurenaido", "ZenMaruGothic")
    ]
    w, bias = head(reference)
    teacher, student = make_session(split(reference), 4), make_session(graph, 4)
    old, new, targets = [], [], []
    for rows in streams:
        y, _, images = zip(*rows)
        images = np.stack(images)
        targets.extend(y)
        new.append(logits(student, images))
        old.append(logits(teacher, images))
        print("Fitted font features", len(images), flush=True)
    # Keep the original three-font fit for the unrestricted 20 groups.
    boundary = len(targets) - len(new[-1])
    data = (w - w.mean(0), bias - bias.mean(), np.concatenate(new),
            np.concatenate(old), np.asarray(targets))
    return data, boundary


def group(a):
    padded = np.pad(a, ((0, -len(a) % 10), (0, 0)), mode="wrap")
    return padded.reshape(-1, 10, a.shape[1]).transpose(0, 2, 1).copy()


def refit_readout(data, palette, ridge, boost, strength, rounds=2):
    """Match reference scores and increase correlation with the class prototype."""
    w, bias, x, old, y = data
    width = x.shape[1]
    h = x.T @ x / len(x)
    scale = np.trace(h) / width
    cross = x.T @ old / len(x)
    mean = x.mean(0)
    target = -w  # the browser subtracts each reconstructed product
    g = target @ cross.T - bias[:, None] * mean + scale * ridge * target
    prototype = np.zeros_like(g)
    np.add.at(prototype, np.asarray(y), mean - x)
    g += prototype * np.float32(boost * scale)
    h += np.eye(width, dtype="f") * np.float32(ridge * scale)
    gain = np.float32(strength / target.std())
    start = group(np.linalg.solve(h, g.T).T * gain)
    basis = TABLE[palette]
    cost = (basis * basis).sum(2) * 0.5

    def nearest(v, j):
        k = j % len(palette)
        scores = v @ basis[k].T - cost[k]
        return palette[k, scores.argmax(1)]

    q = np.stack([nearest(start[:, j], j) for j in range(width)], axis=1)
    corr = group(g * gain).transpose(1, 0, 2).copy()
    matrix = TABLE[q].transpose(0, 2, 1).copy().reshape(-1, width)
    residual = corr - (matrix @ h).T.copy().reshape(width, -1, 10)
    rng = np.random.default_rng(341)
    for _ in range(rounds):
        for j in rng.permutation(width):
            prev = TABLE[q[:, j]]
            q[:, j] = nearest(prev + residual[j] / h[j, j], j)
            delta = TABLE[q[:, j]] - prev
            active = np.flatnonzero(delta.any(axis=1))
            if len(active):
                update(h[j], delta, residual, active)
    return q


def calibrate_readout(codes, x, labels):
    """Balance classes that get consistently high scores on the four fit fonts.

    Use the centered response of each class to its own training examples.
    Three printable seeds per ten outputs approximate these corrections.
    """
    weights = -TABLE[codes[:635]].transpose(0, 2, 1).reshape(6350, -1).copy()
    valid = labels < len(weights)
    ids = labels[valid]
    count = np.bincount(ids, minlength=len(weights))
    scores = np.einsum("ij,ij->i", x[valid] - x.mean(0), weights[ids])
    response = np.bincount(ids, weights=scores, minlength=len(weights)) / np.maximum(count, 1)
    response[count == 0] = response[count > 0].mean()
    r = ((response - response.mean()) / response.std()).astype("f").reshape(-1, 10)
    seeds, gains = [], []
    for _ in range(3):
        gain = np.float32(1.3) * r.std()
        for _ in range(4):
            seed = nearest_seed(r, gain, 32, 127)
            v = TABLE[seed]
            gain = np.float32((r * v).sum() / (v * v).sum())
        seeds.append(seed)
        gains.append(gain)
        r -= gain * v
    # project() subtracts the reconstructed values from the class scores.
    return np.stack(seeds, axis=1), np.array(gains, "f") * np.float32(0.6)


def auxiliary(name, samples):
    """Calibrate compressed layers against the existing ten-bank teacher."""
    model = net().eval() if name.startswith("fold") else alt().eval()
    with np.load("models/" + name + ".npz") as source:
        d = dict(source)
    teacher = student = samples
    for i, layer in enumerate(model):
        if not isinstance(layer, torch.nn.Sequential):
            teacher, student = layer(teacher), layer(student)
            continue
        k = str(i)
        seed, gains, scale, bias = [d[k + suffix] for suffix in "qgsb"]
        op = layer[0]
        depth = 4 if isinstance(op, torch.nn.Conv2d) else (2 if k == "9" else 3)
        target = sum(TABLE[q] * g for q, g in zip(seed, gains, strict=True))
        compressed = beam(target, gains[:depth])

        def apply(x, codes, g):
            value = decode(codes, g, scale, tuple(op.weight.shape), k)
            w, b = torch.from_numpy(value), torch.from_numpy(bias)
            if w.ndim == 4:
                return fn.conv2d(x, w, b, op.stride, op.padding)
            return fn.linear(x, w, b)

        a = apply(teacher, seed, gains)
        b = apply(student, compressed, gains[:depth])
        std, mean = moments(a)
        s, m = moments(b)
        ratio = std / s.clamp_min(0.0001)
        offset = mean - m * ratio
        shape = (1, -1) + (1,) * (a.ndim - 2)
        teacher, student = a.relu(), (b * ratio.view(shape) + offset.view(shape)).relu()
        d[k + "q"], d[k + "g"] = compressed, gains[:depth]
        d[k + "s"] = scale * ratio.numpy()
        d[k + "b"] = bias * ratio.numpy() + offset.numpy()
    return d


def save(name, arrays):
    # Retain sign, exponent and 12 fraction bits. KPC stores the resulting
    # float32 tensors losslessly, including their zero low bytes.
    for k, a in arrays.items():
        if a.dtype == np.float32:
            arrays[k] = ((a.view("u4") + 1024) & 0xFFFFF800).view("f")
    np.savez(OUT / (name + ".npz"), **arrays)
    return describe(name, OUT)


@torch.no_grad()
def main():
    OUT.mkdir(exist_ok=True, parents=True)
    torch.set_num_threads(3)
    graph = onnx.ModelProto()
    model = backbone(BANDS, EARLY[:4], graph)
    data, n = fit_data(onnx.load(obtain(ROOT, "v4.onnx")), graph)
    codes = refit_readout(data, palettes(), 0.25, 3, 0.68, rounds=3)
    # Group 635 straddles the boundary between kanji and kana at ID 6359.
    w, b, x, old, y = data
    tail = (w, b, x[:n], old[:n], y[:n])
    printable = np.arange(32, 127, dtype="u1")[None, :]
    codes[635:] = refit_readout(tail, printable, 0.2, 2, 0.85)[635:]
    model["readout"] = codes
    model["offset"], model["offset_gain"] = calibrate_readout(codes, x, y)
    manifest = {"power_ascii": save("power_ascii", model)}
    torch.set_num_threads(2)
    if not Path("cache/omni.npz").exists():
        pack("omni", omniglot(obtain(ROOT, "images_background.zip")))
    with np.load("cache/omni.npz") as ds:
        x = ds["small"]
    assert x.shape == (1820, 32, 32)
    printed = np.stack([sample32(a) for a in calibration_images()[:256]])
    for fold in range(6):
        # Folds 0..4 never see the four held-out samples of each class.
        # Fold 5 is the deployment model and is never scored on Omniglot.
        available = x[np.arange(len(x)) % 20 // 4 != fold]
        indices = np.random.default_rng(135).permutation(len(available))[:256]
        samples = torch.from_numpy(np.concatenate([available[indices], printed])[:, None])
        samples = samples.float().div(255).contiguous(memory_format=torch.channels_last)
        for prefix in ("fold", "hi_"):
            name = prefix + str(fold)
            manifest[name] = save(name, auxiliary(name, samples))
    (OUT / "manifest.json").write_text(json.dumps(manifest))


if __name__ == "__main__":
    main()
