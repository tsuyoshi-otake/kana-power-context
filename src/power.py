"""Generate weight vectors with the signed low 64 bits of each integer power."""

import ctypes as ct
from pathlib import Path
import numpy as np
import onnx
from onnx import numpy_helper

HEAD = "classifier.4.weight"


def powers(n=10):
    return np.power(
        np.arange(256, dtype=np.uint64)[:, None], np.arange(11, 11 + n, dtype=np.uint64)[None, :]
    ).view(np.int64)


TABLE = powers().astype("f") * np.float32(2.0**-63)


def weights(m):
    return {
        t.name: numpy_helper.to_array(t).copy()
        for t in m.graph.initializer
        if t.name.endswith(".weight")
    }


def vectors(w, key):
    # Only a common offset over ALL classes is removed. It cannot change the ranking.
    z = w.reshape(len(w), -1)
    if key == HEAD:
        z = -(z - z.mean(axis=0))
    scale = (z * z).mean(axis=1) ** 0.5
    scale = np.maximum(scale, 1.0e-10)
    z = z / scale[:, None]
    # Extra outputs in the last group are ignored after reconstruction.
    z = np.pad(z, ((0, (-len(w)) % 10), (0, 0)), mode="wrap")
    return z.reshape(-1, 10, z.shape[1]).transpose(0, 2, 1).copy().reshape(-1, 10), scale


def unvec(v, scale, shape, key):
    cols = int(np.prod(shape[1:]))
    z = v.reshape(-1, cols, 10).transpose(0, 2, 1).reshape(-1, cols)[: len(scale)]
    return (z * (scale[:, None] * (-1 if key == HEAD else 1))).reshape(shape).copy()


def decode(q, gains, scale, shape, key):
    v = np.zeros((q.shape[1], 10), dtype="f")
    for bank, g in zip(q, gains, strict=True):
        v += TABLE[bank] * g
    return unvec(v, scale, shape, key)


def nearest(r, g, lo=0, hi=256):
    t = TABLE[lo:hi] * g
    norm = (t * t).sum(1) * 0.5
    ids = np.empty(len(r), "u1")
    for i in range(0, len(r), 4096):
        dot = r[i : i + 4096] @ t.T
        dot -= norm
        ids[i : i + 4096] = lo + dot.argmax(1)
    return ids


def encode(w, key, banks):
    r, scale = vectors(w, key)
    ids = []
    gains = []
    for i in range(banks):
        s = r[:: max(1, len(r) // 8192)]
        g = np.sqrt(np.mean(s * s)) * np.float32(1.3)
        # Fit a scalar shared by the entire layer for this pass.
        for _ in range(3):
            v = TABLE[nearest(s, g)]
            g = np.float32((s * v).sum() / max((v * v).sum(), 1e-10))
        q = nearest(r, g)
        v = TABLE[q]
        g = np.float32((r * v).sum() / max((v * v).sum(), 1e-10))
        r -= v * g
        ids.append(q)
        gains.append(g)
    return np.stack(ids), np.array(gains, dtype="f"), scale


def line_seed(w):
    # Literal 11..6551 control. Each of 768 columns is determined by ONE byte.
    # Select the sequence with maximum cosine against that target column.
    # A global multiplier leaves the weights at the original RMS.
    p = powers(len(w)).astype("f") * np.float32(2.0**-63)
    t = -(w - w.mean(axis=0))
    z = (p @ t) / np.maximum(1.0e-10, np.linalg.norm(p, axis=1)[:, None])
    q = z.argmax(0).astype("u1")
    y = p[q].T
    gain = t.std() / y.std()
    return q, np.float32(gain), -gain * y


def model_parts(m):
    w = weights(m)
    for t in m.graph.initializer:
        if t.name in w:
            t.ClearField("raw_data")
    return w, np.frombuffer(m.SerializeToString(), "u1")


def write_model(dest, graph, parts):
    arrays = {"graph": graph}
    for k, (q, g, s) in parts.items():
        arrays[k + ".seed"] = q
        arrays[k + ".gain"] = g
        arrays[k + ".scale"] = s
    np.savez(dest, **arrays)


def load_model(path, backend="numpy"):
    if backend == "asm":
        from native import decode as unpack
    else:
        unpack = decode
    with np.load(path, allow_pickle=False) as f:
        m = onnx.load_from_string(f["graph"].tobytes())
        for t in m.graph.initializer:
            k = t.name
            if k.endswith(".weight"):
                assert not t.raw_data and not t.float_data
                w = unpack(f[k + ".seed"], f[k + ".gain"], f[k + ".scale"], tuple(t.dims), k)
                t.CopyFrom(numpy_helper.from_array(w, k))
        onnx.checker.check_model(m)
        return m
