"""Recover strokes from independent synthetic line images on textured backgrounds."""

import time

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from hand_ctc_data import ROOT


class Ink(nn.Module):
    def __init__(self):
        super().__init__()

        def layer(a, b, k=3, s=1, p=1):
            return [nn.Conv2d(a, b, k, s, p, bias=False), nn.BatchNorm2d(b), nn.ReLU()]

        self.net = nn.Sequential(
            *layer(1, 32, 4, 4, 0),
            *layer(32, 40),
            *layer(40, 40),
            *layer(40, 40),
            *layer(40, 40),
            *layer(40, 32),
            nn.Conv2d(32, 16, 1),
        )

    def forward(self, x):
        return F.pixel_shuffle(self.net(x), 4)


def box(x, r):
    p = F.pad(x, (r, r, r, r), mode="replicate").cumsum(3).cumsum(2)
    k = r * 2 + 1
    p = F.pad(p, (1, 0, 1, 0))
    return (
        (p[:, :, k:, k:] - p[:, :, :-k, k:]) - (p[:, :, k:, :-k] - p[:, :, :-k, :-k])
    ) / (k * k)


def generate(letters, b=24, n=96):
    rand = lambda: torch.rand(b, 1, 1, 1)

    def noise(s):
        return F.interpolate(
            torch.randn(b, 1, s, s), size=(n, n), mode="bilinear", align_corners=False
        )

    h = torch.arange(n)
    y = h.view(1, 1, -1, 1)
    x = h.view(1, 1, 1, -1)
    a = torch.randint(0, len(letters), (b * 5,))
    # Up to five lines, with blank margins.
    bank = letters[a].float().view(b, 5, 32, 160) / 255
    bank = bank * (torch.rand(b, 5, 1, 1) > 0.23)
    bank = F.pad(bank, (0, 0, 2, 2)).reshape(b, 1, 180, 160)
    scale = 0.29 + rand() * 0.79
    a = (rand() - 0.5) * 0.3
    xx = (x - 48) * scale + rand() * 50 + 54 + a * (y - 48)
    yy = (y - 48) * scale + rand() * 44 + 66 - a * (x - 48)
    g = torch.stack([xx / 79.5 - 1, yy / 89.5 - 1], dim=-1).squeeze(1)
    letter = F.grid_sample(bank, g, mode="bilinear", align_corners=True)
    letter = letter * (rand() > 0.14)
    letter = torch.clip((letter - rand() * 0.34) * (1.3 + rand() * 3.2), 0.0, 1.0)
    letter = torch.where(rand() < 0.5, letter, letter.transpose(2, 3))
    blur = F.avg_pool2d(letter, 3, 1, 1)
    letter = letter + (blur - letter) * rand() * 0.44
    target = torch.clip((letter - 0.18) * 2.8, 0, 1)

    def rule(p):
        angle = (rand() - 0.5) * 0.48
        if p:
            v = x + angle * y
        else:
            v = y + angle * x
        gap = rand() * 47 + 17
        width = rand() ** 2 * 1.8 + 0.45
        dist = ((v + rand() * gap) % gap - gap * 0.5).abs()
        line = torch.clamp(width + 0.35 - dist, 0, 1)
        return line * (0.12 + 1.0 * rand() ** 2) * (rand() < 0.52)

    first, second = rule(0), rule(1)
    bg = torch.maximum(first, second)
    cloth = (rand() - 0.5) * 0.45
    frequency = rand() * 0.66 + 0.12
    pattern = torch.sin(frequency * (x + cloth * y) + 8 * rand()) * torch.sin(
        frequency * (y - cloth * x) + 7 * rand()
    )
    bg += pattern * rand() ** 2 * 0.82 * (rand() < 0.35)
    bg += noise(4) * rand() ** 2 * 0.22 + noise(12) * rand() ** 2 * 0.11
    bg += torch.randn_like(bg) * rand() ** 2 * 0.16
    border = (x + (rand() - 0.5) * y) < (rand() * 100 - 25)
    bg += border.float() * (rand() > 0.87) * (rand() - 0.5) * 3
    ink = torch.maximum(bg, letter * (0.66 + 0.67 * rand() + noise(3) * 0.08))
    ink += 0.5 * bg * (bg < 0)
    ink += noise(2) * rand() ** 2 * 0.27 + torch.randn_like(bg) * rand() * 0.05
    ink = ink + (F.avg_pool2d(ink, 3, 1, 1) - ink) * rand() ** 2 * 0.84
    r = int(torch.randint(10, 27, (1,)))
    residual = ink - box(ink, r)
    x = residual / torch.sqrt(
        box(residual**2, 16).clamp_min(0) + (0.011 + 0.12 * rand() ** 2) ** 2
    )
    x = x.clamp(-6, 6) * torch.sign(rand() - 0.5)
    return x, target


def train():
    torch.manual_seed(43191)
    torch.set_num_threads(3)
    letters = torch.from_numpy(
        np.concatenate([np.load(ROOT / f"ctc{j}.npz")["x"] for j in range(6)])
    )
    model = Ink().to(memory_format=torch.channels_last)
    opt = torch.optim.AdamW(model.parameters(), lr=0.004)
    steps = 4400
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        opt, 0.004, total_steps=steps, pct_start=0.09
    )
    t = time.monotonic()
    for j in range(steps):
        data, target = generate(letters[:53040])
        logits = model(data)
        loss = F.binary_cross_entropy_with_logits(
            logits, target, weight=1 + 2.6 * target
        )
        opt.zero_grad(set_to_none=True)
        loss.backward()
        opt.step()
        scheduler.step()
        if j % 200 == 199 or j in (0, 50):
            with torch.no_grad():
                model.eval()
                vx, vy = generate(letters[53040:], 48)
                p = model(vx) > 0
                y = vy > 0.5
                print(
                    j,
                    loss.item(),
                    2 * (p & y).sum().item() / (p.sum() + y.sum()).item(),
                    round(time.monotonic() - t, 1),
                    flush=True,
                )
                torch.save(model.state_dict(), ROOT / "ink.pt")
                model.train()


if __name__ == "__main__":
    train()
