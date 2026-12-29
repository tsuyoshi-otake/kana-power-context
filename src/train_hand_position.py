"""Dilated line convolutions for separation and centre evidence."""

import base64
import math
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from power import decode, encode

root = Path("cache/hand-position")
torch.manual_seed(171234)
torch.set_num_threads(2)
shape = [
    (26, 40, 5, 1),
    (40, 50, 5, 1),
    (50, 60, 3, 2),
    (60, 60, 3, 4),
    (60, 60, 3, 6),
    (60, 50, 3, 2),
    (50, 40, 3, 1),
    (40, 8, 1, 1),
]


def make():
    layers = []
    for n, m, k, d in shape:
        layers.append(nn.Conv1d(n, m, k, dilation=d, padding=d * (k // 2)))
        if m != 8:
            layers.extend([nn.BatchNorm1d(m), nn.ReLU()])
    return nn.Sequential(*layers)


def compact(net, example):
    data = bytearray()
    check = example
    for i, (n, m, k, d) in enumerate(shape):
        layer = net[i * 3]
        if m != 8:
            layer = torch.nn.utils.fusion.fuse_conv_bn_eval(layer, net[i * 3 + 1])
        weight = layer.weight.detach().numpy().transpose(0, 2, 1).copy().reshape(m, -1)
        q, g, s = encode(weight, "", 18)
        restored = (
            decode(q, g, s, weight.shape, "").reshape(m, k, n).transpose(0, 2, 1).copy()
        )
        for arr in [q, g, s, layer.bias.detach().numpy()]:
            data.extend(arr.tobytes())
        check = F.conv1d(
            check,
            torch.from_numpy(restored),
            layer.bias,
            dilation=d,
            padding=d * (k // 2),
        )
        if m != 8:
            check = F.relu(check)
    out = root / "hand-position-data.js"
    out.write_text(
        "export const encoded = '" + base64.b64encode(data).decode("ascii") + "';\n"
    )
    print(
        "bytes/packed error",
        len(data),
        float((check.sigmoid() - net(example).sigmoid()).abs().mean()),
        flush=True,
    )
    return check


def train():
    # Keep the 24,000 training and validation examples in byte format.
    x, y = [
        torch.from_numpy(
            np.concatenate([np.load(root / f"synth{i}.npz")[name] for i in range(4)])
        )
        for name in ("x", "y")
    ]
    net = make()
    batch = 48
    epochs = 12
    opt = torch.optim.AdamW(net.parameters(), lr=0.003, weight_decay=0.001)
    count = len(x) - 768
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        opt,
        max_lr=0.003,
        total_steps=epochs * math.ceil(count / batch),
        pct_start=0.105,
    )
    weights = torch.tensor([3.0, 1.5, 0.45, 0.4, 0.42, 0.42, 0.45, 0.38]).view(1, -1, 1)
    start = time.time()
    for epoch in range(1, epochs + 1):
        net.train()
        for i, p in enumerate(torch.randperm(count).split(batch)):
            out = net(x[p].float() / 16)
            loss = F.binary_cross_entropy_with_logits(
                out, y[p].float() / 255, weight=weights
            )
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            scheduler.step()
            if i % 100 == 0:
                print(
                    "learning",
                    epoch,
                    i,
                    round(float(loss.detach()), 4),
                    round(time.time() - start, 1),
                    flush=True,
                )
        net.eval()
        with torch.no_grad():
            out = torch.cat(
                [net(b.float() / 16).sigmoid() for b in x[count:].split(batch)]
            )
            print(
                "validation",
                epoch,
                (out - y[count:].float() / 255).abs().mean((0, 2)).tolist(),
                flush=True,
            )
            if epoch == epochs:
                compact(net, x[-32:].float() / 16)


if __name__ == "__main__":
    train()
