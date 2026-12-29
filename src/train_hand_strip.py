"""Variable-width, bidirectional strip encoder for mixed-script handwriting."""

import base64
import math
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from power import decode, encode

root = Path("cache/hand-strip")
torch.manual_seed(40027)
torch.set_num_threads(3)
spec = [
    (24, 50, 5, 1),
    (50, 60, 5, 1),
    (60, 80, 3, 1),
    (80, 90, 3, 2),
    (90, 90, 3, 4),
    (90, 80, 3, 2),
    (80, 80, 3, 1),
    (80, 81, 1, 1),
]
layers = []
for n, m, k, d in spec:
    layers.append(nn.Conv1d(n, m, k, dilation=d, padding=d * (k // 2)))
    if m != 81:
        layers.extend([nn.BatchNorm1d(m), nn.ReLU()])
net = nn.Sequential(*layers)
X, Y, Z = [
    torch.from_numpy(
        np.concatenate([np.load(root / f"rows{j}.npz")[key] for j in range(5)])
    )
    for key in ("X", "Y", "Z")
]


def export():
    banks = 14
    data = bytearray()
    for i, (n, m, k, d) in enumerate(spec):
        layer = net[i * 3]
        if m != 81:
            layer = torch.nn.utils.fusion.fuse_conv_bn_eval(layer, net[i * 3 + 1])
        weight = layer.weight.detach().numpy().transpose(0, 2, 1).copy().reshape(m, -1)
        q, g, s = encode(weight, "", banks)
        restored = (
            decode(q, g, s, weight.shape, "").reshape(m, k, n).transpose(0, 2, 1).copy()
        )
        net[i * 3] = layer
        if m != 81:
            net[i * 3 + 1] = nn.Identity()
        layer.weight.copy_(torch.tensor(restored))
        for arr in [q, g, s, layer.bias.detach().numpy()]:
            data.extend(arr.tobytes())
    (root / "hand-strip-data.js").write_text(
        "export const encoded = '" + base64.b64encode(data).decode("ascii") + "';\n"
    )
    print("power bytes", len(data))


def train():
    start = time.time()
    num = len(X) - 800
    batch = 64
    epochs = 13
    y = Y.long()
    weight = torch.ones(80)
    weight[76] = 0.37
    weight[79] = 0.64
    opt = torch.optim.AdamW(net.parameters(), lr=0.003)
    sched = torch.optim.lr_scheduler.OneCycleLR(
        opt, max_lr=0.003, total_steps=epochs * math.ceil(num / batch), pct_start=0.115
    )

    def validate():
        net.eval()
        a = torch.cat([net(z.float() / 255) for z in X[num:].split(batch)])
        b = y[num:]
        pr = a[:, :80].argmax(1)
        latin = (b < 76) & (Z[num:] > 160)
        print(
            "valid",
            float((pr == b).float().mean()),
            float((pr[latin] == b[latin]).float().mean()),
            "false",
            float((pr[b == 76] < 76).float().mean()),
            flush=True,
        )

    for epoch in range(epochs):
        net.train()
        for i, p in enumerate(torch.randperm(num).split(batch)):
            out = net(X[p].float() / 255)
            ctr = Z[p].float() / 255
            cls = F.cross_entropy(out[:, :80], y[p], weight=weight, reduction="none")
            loss = (
                cls * (ctr * 1.5 + 0.5)
            ).mean() + 1.2 * F.binary_cross_entropy_with_logits(out[:, 80], ctr)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
            if i % 200 == 0:
                print(
                    "loss",
                    epoch,
                    i,
                    round(loss.item(), 4),
                    round(time.time() - start, 1),
                    flush=True,
                )
        torch.save(net.state_dict(), root / "float.pt")
        with torch.no_grad():
            validate()
    with torch.no_grad():
        export()
        validate()
        torch.save(net.state_dict(), root / "eval.pt")


if __name__ == "__main__":
    train()
