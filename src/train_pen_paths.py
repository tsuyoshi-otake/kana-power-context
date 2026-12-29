"""Fit a segmental path score on real handwritten lines, one held-out writer group per model."""

import ctypes as ct
import json
import random
import struct
import sys
import time
import zlib
from pathlib import Path

import numpy as np
import torch
from torch import nn

from power import decode, encode

WORK = Path("cache/jw/joint11")
WIDTH = 152
BANKS = 15


def library():
    lib = ct.CDLL(str(WORK / "pen_paths.so"))
    ptr = ct.c_void_p
    lib.align_line.argtypes = [ct.c_int, ct.c_int, ptr, ct.c_int, ptr, ptr]
    lib.align_line.restype = ct.c_int
    lib.path_gradient.argtypes = [ct.c_int, ptr, ptr, ptr, ptr, ptr]
    lib.path_gradient.restype = ct.c_double
    return lib


def rows(fold, exclude, lib):
    gold = {
        (k, i): t
        for k, i, t, q, v in json.loads((WORK / "labels.json").read_text())
        if k not in exclude
    }
    out = []
    edited = total = 0
    for k in range(1065):
        if k in exclude:
            continue
        data = zlib.decompress((WORK / f"aug{fold}/{k}.bin").read_bytes(), -15)
        p = i = 0
        while p < len(data):
            w, n, nodes = struct.unpack_from("<III", data, p)
            p += 12
            t = gold.get((k, i))
            i += 1
            length = (w + 8) * n
            offset = p
            p += length
            if not n or not t:
                continue
            if (
                w != WIDTH
                or not (1 < nodes < 16384 and 0 < n < 100000)
                or nodes * (len(t) + 1) > 10_000_000
            ):
                raise ValueError("Invalid graph dimensions")
            a = np.frombuffer(data, np.int8, length, offset).reshape(n, w + 8)
            e = a[:, :8].copy().view("<u2")
            if not (
                np.all(e[:, 0] < e[:, 1])
                and e[-1, 1] == nodes - 1
                and np.all(e[:-1, 1] <= e[1:, 1])
            ):
                raise ValueError("Invalid graph edges")
            x = a[:, 8:].copy()
            target = np.array(list(map(ord, t)), dtype=np.int32)
            y = np.zeros(n, "f")
            errors = lib.align_line(
                n, nodes, e.ctypes.data, len(t), target.ctypes.data, y.ctypes.data
            )
            assert 0 <= errors
            edited += errors
            total += len(t)
            if errors > len(t) * 0.56 or y.sum() < 1:
                continue
            out.append((x, e, y))
        assert p == len(data)
    print(
        "source",
        fold,
        len(out),
        sum(len(x) for x, e, y in out),
        edited,
        total,
        flush=True,
    )
    return out


def pack(net, fold, suffix=""):
    buf = bytearray()
    for layer in net:
        if not isinstance(layer, nn.Linear):
            continue
        weight = layer.weight.detach().numpy()
        q, g, s = encode(weight, "", BANKS)
        layer.weight.data.copy_(torch.from_numpy(decode(q, g, s, weight.shape, "")))
        for v in [q, g, s, layer.bias.detach().numpy()]:
            buf.extend(v.tobytes())
    dest = WORK / f"rank2-{fold}{suffix}.bin"
    dest.write_bytes(buf)
    # Regression vector from independently decoded NumPy weights.
    print(
        "bytes",
        len(buf),
        "test",
        net(torch.arange(WIDTH).float().remainder(29) / 48).item(),
        flush=True,
    )


def train(fold, epochs=8):
    lib = library()
    torch.manual_seed(84724)
    rng = random.Random(84724)
    hold = set(json.loads((WORK / "folds.json").read_text())[fold])
    data = rows(fold, hold, lib)
    net = nn.Sequential(
        nn.Linear(WIDTH, 90),
        nn.ReLU(),
        nn.Linear(90, 50),
        nn.ReLU(),
        nn.Linear(50, 20),
        nn.ReLU(),
        nn.Linear(20, 1),
    )
    opt = torch.optim.AdamW(net.parameters(), lr=0.003)
    batch = 46
    sch = torch.optim.lr_scheduler.OneCycleLR(
        opt,
        0.004,
        epochs=epochs,
        steps_per_epoch=(len(data) + batch - 1) // batch,
        pct_start=0.13,
    )
    start = time.monotonic()
    for ep in range(epochs):
        rng.shuffle(data)
        loss = count = 0
        for j in range(0, len(data), batch):
            group = data[j : j + batch]
            lengths = np.array([len(r[2]) for r in group], np.int32)
            x, e, y = [np.concatenate(field) for field in zip(*group, strict=True)]
            values = torch.from_numpy(x).float() / 48
            opt.zero_grad(set_to_none=True)
            logits = net(values).flatten().contiguous()
            grad = torch.empty_like(logits)
            loss += lib.path_gradient(
                len(group),
                lengths.ctypes.data,
                e.ctypes.data,
                logits.data_ptr(),
                y.ctypes.data,
                grad.data_ptr(),
            )
            n = float(y.sum())
            count += n
            logits.backward(grad / n)
            torch.nn.utils.clip_grad_norm_(net.parameters(), 4)
            opt.step()
            sch.step()
        print(
            "rank",
            fold,
            ep,
            round(loss / count, 4),
            round(time.monotonic() - start, 2),
            flush=True,
        )
    torch.save(net.state_dict(), WORK / f"rank2-{fold}.pt")
    pack(net.eval(), fold)


if __name__ == "__main__":
    torch.set_num_threads(3)
    for f in sys.argv[1:]:
        train(int(f))
