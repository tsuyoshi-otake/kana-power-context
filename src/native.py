"""Native Linux x86-64 AVX implementation. All array bounds checked before calling assembly."""

import ctypes as ct
from pathlib import Path
import numpy as np
from power import unvec

lib = ct.CDLL(str(Path(__file__).resolve().parent.parent / "libpower.so"))
lib.powers64.argtypes = [ct.c_void_p]
lib.powers64.restype = None
for method in (lib.expand10, lib.score10):
    method.argtypes = [ct.c_void_p] * 4 + [ct.c_size_t] * 2
    method.restype = None
raw = np.empty((256, 10), dtype=np.int64)
lib.powers64(raw.ctypes.data)
tab = np.ldexp(raw.astype("f"), -63)
tab64 = np.ldexp(raw.astype(float), -63)


def decode(q, gains, scale, shape, key):
    q = np.ascontiguousarray(q, "u1")
    g = np.ascontiguousarray(gains, "f")
    assert q.ndim == 2 and q.size and len(q) == g.size
    out = np.empty((q.shape[1], 10), "f")
    lib.expand10(q.ctypes.data, g.ctypes.data, out.ctypes.data, tab.ctypes.data, len(out), len(g))
    return unvec(out, scale, shape, key)


def score(q, x, classes=6541):
    x = np.ascontiguousarray(x, "d").reshape(-1)
    q = np.ascontiguousarray(q, "u1")
    groups = (classes + 9) // 10
    if classes <= 0 or not x.size or q.size != groups * x.size:
        raise ValueError("bad dimensions")
    out = np.empty(groups * 10, "d")
    lib.score10(q.ctypes.data, x.ctypes.data, out.ctypes.data, tab64.ctypes.data, len(x), groups)
    return out[:classes]
