"""Reconstruct the ASCII image model from KanjiDNN v4 in cache/base/.

Run from the repository root after 'make fit.so'. This is independent of kana
training, needs only calibration fonts, and never overwrites shipped weights.
"""

import os
import sys
import json
from pathlib import Path
import hashlib

import numpy as np
import onnx
from onnx import numpy_helper

from cache_net import make_session, split
from check_tomoe import obtain, logits
from calibration import calibrate
from fonts import render
from power import HEAD, TABLE, nearest, model_parts, load_model, encode, write_model

ROOT = Path(__file__).resolve().parents[1]


def head(model):
    d = {
        t.name: numpy_helper.to_array(t)
        for t in model.graph.initializer
        if t.name.startswith("classifier.4")
    }
    return d[HEAD], d["classifier.4.bias"]


def printable(r, g):
    return nearest(r, g, 32, 127)


def teach(body, passes=4, selector=nearest, suffix="seed"):
    # Jointly approximate the reference matrix and scores on two calibration fonts.
    mat, b = head(onnx.load("data/v4.onnx"))
    src = np.concatenate([np.load(f"cache/orig_serif{i}.npy") for i in [0, 1]])
    x = np.concatenate([np.load(f"cache/{body}_serif{i}.npy") for i in [0, 1]])
    y = mat - mat.mean(axis=0)
    # Center all scores by the same value. Encode the class intercept in seed choices.
    gain = np.float32(1 / (1.3745 * y.std()))
    target = -gain * y
    bias = -gain * (b - b.mean())
    # Optimize ||XQ - teacher||^2 + ridge*||Q - target||^2.
    d = x.shape[1]
    h = x.T @ x / len(x)
    lam = np.float32(1.5 * np.trace(h) / d)
    cross = x.T @ src / len(x)
    h += np.eye(d, dtype="f") * lam
    g = target @ cross.T + bias[:, None] * x.mean(0) + lam * target

    def group(w):
        return (
            np.pad(w, ((0, (-len(w)) % 10), (0, 0)), mode="wrap")
            .reshape(-1, 10, d)
            .transpose(0, 2, 1)
            .copy()
        )

    t = group(target)
    q = selector(t.reshape(-1, 10), 1).reshape(-1, d)
    corr = group(g).transpose(1, 0, 2).copy()
    # Compute the gradient sufficient statistic and update it after every coordinate.
    residual = corr - (TABLE[q].transpose(0, 2, 1).copy().reshape(-1, d) @ h).T.copy().reshape(
        d, -1, 10
    )
    rng = np.random.default_rng(341)
    for i in range(passes):
        changed = 0
        for j in rng.permutation(d):
            old = TABLE[q[:, j]]
            pick = selector(old + residual[j] / h[j, j], 1)
            changed += int((q[:, j] != pick).sum())
            delta = TABLE[pick] - old
            q[:, j] = pick
            active = np.flatnonzero(delta.any(axis=1))
            # Only update affected rows.
            if len(active) > 0:
                update(h[j], delta, residual, active)
        print(body, i, changed, flush=True)
    q.tofile(f"models/{body}_{suffix}.bin")


def update(h, delta, res, active):
    from ctypes import CDLL, c_void_p, c_int

    if not hasattr(update, "c"):
        f = CDLL(str(ROOT / "fit.so")).adjust
        f.argtypes = [c_void_p, c_void_p, c_void_p, c_void_p, c_int, c_int, c_int]
        f.restype = None
        update.c = f
    update.c(
        h.ctypes.data,
        delta.ctypes.data,
        res.ctypes.data,
        active.ctypes.data,
        len(active),
        len(h),
        len(delta),
    )


def samples(body, part):
    a = []
    c = []
    for f in part:
        x = np.load(f"cache/{body}_{f}.npy")
        y = np.load(f"cache/{f}.npz")["y"] if f != "serif0" else np.arange(6541)
        a.append(x)
        c.append(y)
    return np.concatenate(a), np.concatenate(c)


def projection(q):
    return -TABLE[q].transpose(0, 2, 1).reshape(6550, 768).copy()[:6541]


def hard(x, y, w):
    # Limit training updates to examples with a small initial margin.
    hard_examples = []
    for i in range(0, len(x), 1024):
        z = x[i : i + 1024] @ w.T
        j = np.arange(len(z)), y[i : i + 1024]
        score = z[j]
        z[j] = -1e6
        hard_examples.extend(i + np.where(score - z.max(1) < 3)[0])
    return x[hard_examples], y[hard_examples]


def evolve(body, selector=nearest, source="seed", dest="margin"):
    q = np.fromfile(f"models/{body}_{source}.bin", "u1").reshape(655, 768)
    w = projection(q)
    train, labels = samples(body, ["ZenKurenaido", "HinaMincho", "serif0"])
    mu = train.mean(axis=0)
    x, y = hard(train, labels, w)
    print("active", body, len(x), flush=True)
    val, gold = samples(body, ["ZenMaruGothic"])
    original = TABLE[q].copy()
    delta = np.zeros((6550, 768), "f")
    saved = q.copy()
    history = []
    best = -1
    for epoch in range(9):
        z = x @ w.T
        k = np.arange(len(x)), y
        positive = z[k]
        z[k] = -1.0e6
        neg = z.argmax(1)
        gap = positive - z[np.arange(len(z)), neg]
        hits = int(((val @ w.T).argmax(axis=1) == gold).sum())
        hist = {
            "step": epoch,
            "errors_active": int((gap < 0).sum()),
            "validation": hits,
            "changed": int(np.any(original != TABLE[q], 2).sum()),
        }
        print(hist, flush=True)
        history.append(hist)
        if hits > best:
            best = hits
            saved = q.copy()
            n = epoch
        # Relax the discrete choices in the direction of a multi-class margin.
        # Centering the update prevents systematic shifts for non-target images.
        a = np.where(gap < 0.90)[0]
        u = x[a] - mu
        step = (0.9 - gap[a]).clip(max=4.0) / np.maximum((u * u).sum(axis=1), 1.0)
        u *= step[:, None]
        grad = np.zeros_like(delta)
        np.add.at(grad, y[a], -u)
        np.add.at(grad, neg[a], u)
        count = np.bincount(np.r_[y[a], neg[a]], minlength=len(delta))
        delta = 0.94 * delta + 2.5 * grad / np.maximum(1, count[:, None].astype("f")) ** 0.5
        t = original + delta.reshape(655, 10, 768).transpose(0, 2, 1)
        q = selector(t.reshape(-1, 10), 1).reshape(-1, 768)
        w = projection(q)
    saved.tofile(f"models/{body}_{dest}.bin")
    Path(f"results/{body}_{dest}_selection.json").write_text(
        json.dumps(dict(selected=n, history=history), indent=2) + "\n"
    )


def rebuild(noto_dir):
    work = ROOT / "cache/base"
    for sub in ["data", "cache", "models", "results"]:
        (work / sub).mkdir(parents=True, exist_ok=True)
    os.chdir(work)
    obtain(Path("data"), "KanjiDNN_v4_classes.json")
    teacher = onnx.load(obtain(Path("data"), "v4.onnx"))
    original = make_session(split(teacher), 6)
    weights, graph = model_parts(teacher)
    coded = {k: encode(w, k, 6) for k, w in weights.items()}
    write_model("models/backbone.npz", graph, coded)
    compact = make_session(load_model("models/backbone.npz"), 6)
    calibrate(noto_dir)
    for j in (0, 1):
        x = np.load(f"cache/serif{j}.npy")
        for key, session in [("orig", original), ("fast", compact)]:
            print(key, j, flush=True)
            np.save(f"cache/{key}_serif{j}.npy", logits(session, x))
    for name in ("ZenKurenaido", "HinaMincho", "ZenMaruGothic"):
        print(name, flush=True)
        render(name)
        with np.load(f"cache/{name}.npz") as f:
            np.save(f"cache/fast_{name}.npy", logits(compact, f["x"]))
    teach("fast", selector=printable, suffix="ascii0")
    evolve("fast", selector=printable, source="ascii0", dest="ascii")
    with np.load("models/backbone.npz") as f:
        arrays = {k: f[k] for k in f.files if k != "graph"}
    # Re-serialize the decoded tensors to match the original ONNX metadata.
    _, arrays["graph"] = model_parts(load_model("models/backbone.npz"))
    arrays["readout"] = np.fromfile("models/fast_ascii.bin", "u1").reshape(655, 768)
    path = work / "models/power_ascii.npz"
    np.savez(path, **arrays)
    load_model(path)
    print(path, hashlib.sha256(path.read_bytes()).hexdigest())
    print("Byte identical:", path.read_bytes() == (ROOT / "models/power_ascii.npz").read_bytes())


if __name__ == "__main__":
    rebuild(Path(sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/opentype/noto").resolve())
