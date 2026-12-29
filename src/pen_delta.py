"""Pack an additive fine-tuning update relative to the distributed CTC weights."""

import hashlib
import sys
from pathlib import Path

import numpy as np

from hand_ctc_data import ROOT
from power import decode, encode

SHAPES = [
    (40, 16),
    (60, 360),
    (90, 540),
    (180, 540),
    (180, 540),
    (160, 540),
    (384, 160),
]


def unpack(path, banks=16):
    data = path.read_bytes()
    p = 0
    for rows, cols in SHAPES:
        n = ((rows + 9) // 10) * cols
        q = np.frombuffer(data, np.uint8, banks * n, p).reshape(banks, n)
        p += banks * n
        params = np.frombuffer(data, "<f4", banks + rows * 2, p)
        p += len(params) * 4
        g, s, b = np.split(params, [banks, banks + rows])
        yield decode(q, g, s, (rows, cols), ""), b
    assert p == len(data)


def pack(fold, banks=6):
    src = unpack(ROOT / f"pen-{fold}.bin")
    base = unpack(Path("models/packed/hand-ctc.bin"))
    data = bytearray()
    for (real, b), (old, _) in zip(src, base, strict=True):
        q, g, s = encode(real - old, "", banks)
        for a in (q, g, s, b):
            data.extend(a.tobytes())
    dest = ROOT / f"adapt-{fold}.bin"
    dest.write_bytes(data)
    print(fold, len(data), hashlib.sha256(data).hexdigest(), flush=True)


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        pack(int(arg))
