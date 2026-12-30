"""Tune only channel responses of the frozen power-coded CNN."""

import argparse
import copy
import json
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

import aux_cache
import visual
from dataset import chidx, labels
from net import augment

work = Path("cache/adapt")
base = Path("cache/refined")


def pair(f):
    if f < 5:
        return aux_cache.model_pair("fold" + str(f), base / "folds")
    for tag in ("fold5", "hi_5"):
        obj = json.loads((work / (tag + ".json")).read_text())
        with np.load(base / "folds" / (tag[:-1] + "0.npz")) as reference:
            arrays = {
                k: np.asarray(obj[k], dtype=reference[k].dtype).reshape(
                    reference[k].shape
                )
                for k in reference
            }
        np.savez(work / (tag + ".npz"), **arrays)
    return aux_cache.model_pair("fold5", work)


def training(f):
    om = np.fromfile(base / "omni.small", dtype="u1").reshape(-1, 32, 32)
    ids = np.array(json.loads((base / "omni.json").read_text()))
    mask = np.arange(len(ids)) % 20 // 4 != f
    a = [np.load(work / f"train{j}.npz") for j in [2, 3, 4]]
    return [
        (torch.tensor(om[mask]), torch.tensor([chidx[labels[i]] for i in ids[mask]])),
        (
            torch.tensor(np.concatenate([t["small"] for t in a])),
            torch.tensor(np.concatenate([t["y"] for t in a]), dtype=torch.long),
        ),
    ]


def sample(d, n):
    x, y = d
    idx = torch.randint(len(x), (n,))
    return x[idx], y[idx]


class ChannelResponse(nn.Module):
    def __init__(self, n):
        super().__init__()
        self.mult = nn.Parameter(torch.ones(n))
        self.shift = nn.Parameter(torch.zeros(n))

    def forward(self, x):
        shape = [1, -1] + [1] * (x.dim() - 2)
        return self.mult.view(shape) * x + self.shift.view(shape)


def tune(f, j, steps=180):
    start = time.time()
    torch.set_num_threads(2)
    torch.manual_seed(4567 + f * 113 + j)
    net, q = pair(f)[j]
    w = torch.from_numpy(visual.project(q)[:93].astype("f") * 0.42)
    teacher = copy.deepcopy(net)
    for group in net:
        if isinstance(group, nn.Sequential):
            group[1] = ChannelResponse(len(group[0].bias))
    avg = copy.deepcopy(net)
    opt = torch.optim.Adam([p for p in net.parameters() if p.requires_grad], lr=0.004)
    ds = training(f)
    for i in range(steps):
        n = 64
        a, b = sample(ds[0], n // 4)
        c, d = sample(ds[1], n - len(b))
        yy = torch.cat((b, d))
        order = torch.randperm(n)
        x = augment(torch.cat((a, c))[order], 0.58 if i % 4 else 0.16).contiguous(
            memory_format=torch.channels_last
        )
        t = yy[order]
        with torch.no_grad():
            orig = teacher(x) @ w.T
        opt.zero_grad(set_to_none=True)
        z = net(x) @ w.T
        opt.param_groups[0]["lr"] = 0.004 * (
            0.13 + 0.87 * np.cos(np.pi * i / (2 * steps)) ** 2
        )
        # Reduce the contribution of possible box/label mismatches.
        ce = F.cross_entropy(z, t, reduction="none")
        # Distill the old scores on the augmented images to limit drift.
        loss = (
            ce * (0.35 + 0.65 * (F.cross_entropy(orig, t, reduction="none") < 6))
        ).mean() + 0.04 * (z - orig).square().mean()
        loss.backward()
        opt.step()
        with torch.no_grad():
            torch._foreach_lerp_(list(avg.parameters()), list(net.parameters()), 0.14)
    print(
        "fit",
        f,
        j,
        steps,
        round(loss.item(), 3),
        round(time.time() - start, 1),
        flush=True,
    )
    buf = []
    for layer in avg:
        if not isinstance(layer, nn.Sequential):
            continue
        for param, offset in [(layer[1].mult, 1), (layer[1].shift, 0)]:
            code = np.rint((param.detach().numpy() - offset) * 448)
            assert abs(code).max() <= 127
            buf.append(code.astype("i1"))
    return np.concatenate(buf)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("folds", type=int, nargs="*", default=list(range(6)))
    args = parser.parse_args()
    for f in args.folds:
        assert 0 <= f <= 5
        codes = np.concatenate([tune(f, j) for j in (0, 1)])
        assert codes.size == 2416
        codes.tofile(work / f"fold{f}.bin")


if __name__ == "__main__":
    main()
