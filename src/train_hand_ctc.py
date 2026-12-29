"""Train a horizontal line encoder with CTC and auxiliary center/width losses."""

import math
import time

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from hand_ctc_data import ALPHABET, ROOT, T

N = len(ALPHABET)


class CTC(nn.Module):
    def __init__(self):
        super().__init__()

        def block(a, b, k, stride, p):
            return [
                nn.Conv2d(a, b, k, stride, p, bias=False),
                nn.BatchNorm2d(b),
                nn.ReLU(),
            ]

        self.patch = nn.Sequential(
            *block(1, 40, 4, 4, 0),
            *block(40, 60, 3, (2, 1), 1),
            *block(60, 90, 3, (2, 1), 1),
        )
        self.body = nn.Sequential(
            *block(180, 180, (1, 3), 1, (0, 1)),
            *block(180, 180, (1, 3), 1, (0, 1)),
            *block(180, 160, (1, 3), 1, (0, 1)),
            nn.Conv2d(160, N + 2, 1),
        )

    def forward(self, x):
        b = self.patch(x)
        b = b.permute(0, 3, 2, 1).reshape(len(x), 1, -1, 180).permute(0, 3, 1, 2)
        return self.body(b).squeeze(2).transpose(1, 2)


def prepare():
    x, y, z = [
        torch.from_numpy(
            np.concatenate([np.load(ROOT / f"ctc{j}.npz")[k] for j in range(6)])
        )
        for k in ("x", "y", "z")
    ]
    y = y.long()
    return x, y, z


def train():
    torch.manual_seed(671918)
    torch.set_num_threads(5)
    model = CTC().to(memory_format=torch.channels_last)
    x, y, z = prepare()
    batch = 96
    steps = math.ceil((len(x) - 960) / batch)
    epochs = 13
    opt = torch.optim.AdamW(model.parameters(), lr=0.003)
    sch = torch.optim.lr_scheduler.OneCycleLR(
        opt, 0.003, steps_per_epoch=steps, epochs=epochs, pct_start=0.12
    )
    sizes = (y != 0).sum(1)
    order = (y == 0).int().argsort(dim=1, stable=True)
    sentences = y.gather(1, order)
    w = torch.ones(N)
    w[0] = 0.22
    w[1] = 0.58

    def inspect():
        model.eval()
        v = torch.cat([model(q[:, None].float() / 255) for q in x[-960:].split(batch)])
        p = v[:, :, :N].argmax(2)
        target = y[-960:]

        def rows(q):
            return [
                a[(a > 0) & (a != torch.roll(F.pad(a, (0, 1)), 1)[:-1])].tolist()
                for a in q
            ]

        a = rows(p)
        b = [q[q > 0].tolist() for q in target]
        from rapidfuzz.distance.Levenshtein import distance

        print(
            "valid",
            sum(distance(i, j) for i, j in zip(a, b)) / sum(map(len, b)),
            sum(i == j for i, j in zip(a, b)),
            "correct length",
            sum(len(i) == len(j) for i, j in zip(a, b)),
            "blank",
            (p == 0).float().mean().item(),
            flush=True,
        )

    start = time.monotonic()
    for ep in range(epochs):
        model.train()
        for j, ids in enumerate(torch.randperm(len(x) - 960).split(batch)):
            q = x[ids][:, None].float() / 255
            q = q * torch.empty(len(q), 1, 1, 1).uniform_(0.85, 1.2)
            v = model(q)
            logits = v[:, :, :N]
            clas = F.cross_entropy(logits.reshape(-1, N), y[ids].flatten(), weight=w)
            offsets = z[ids]
            geo = (
                ((v[:, :, N:] - offsets[:, :, :2]) ** 2).sum(2) * offsets[:, :, 2]
            ).sum() / offsets[:, :, 2].sum()
            loss = clas + geo * 1.9
            if ep > 0:
                ctc = F.ctc_loss(
                    logits.log_softmax(2).transpose(0, 1),
                    sentences[ids],
                    torch.full((len(ids),), T),
                    sizes[ids],
                    zero_infinity=True,
                )
                loss = 0.65 * clas + 0.55 * ctc + geo * 1.6
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
            opt.step()
            sch.step()
            if j % 100 == 0:
                print(
                    "loss",
                    ep,
                    j,
                    round(loss.item(), 4),
                    round(geo.item(), 3),
                    round(time.monotonic() - start, 1),
                    flush=True,
                )
        with torch.no_grad():
            inspect()
        torch.save(model.state_dict(), ROOT / f"epoch{ep}.pt")


if __name__ == "__main__":
    train()
