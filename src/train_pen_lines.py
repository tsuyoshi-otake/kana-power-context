"""Adapt the synthetic CTC encoder on writer-disjoint real horizontal lines."""

import json
import random
import sys
import time
from pathlib import Path

import numpy as np
import torch
from torch.nn import functional as F

from export_hand_ctc import export
from hand_ctc_data import ALPHABET, ROOT
from train_hand_ctc import CTC, N

WORK = Path("cache/jw/joint11")


def examples(work, fold):
    hold = set(json.loads((work / "folds.json").read_text())[fold])
    rows = json.loads((work / "labels.json").read_text())
    ids = {c: i for i, c in enumerate(ALPHABET) if i}
    mapping = {",": "、", "‐": "-", "−": "-", "–": "-", "·": "・"}
    wanted = {
        (k, i): torch.tensor(
            [ids.get(mapping.get(c, c), 1) for c in t], dtype=torch.long
        )
        for k, i, t, q, v in rows
        if not v and k not in hold and q >= 0.6 and len(t) >= 3
    }
    data = []
    for k in sorted({k for k, i in wanted}):
        path = work / "raster" / str(k)
        meta = json.loads(path.with_suffix(".json").read_text())["meta"]
        gray = path.with_suffix(".gray").read_bytes()
        offset = 0
        for i, row in enumerate(meta):
            images = []
            for view in row["views"]:
                w = view["width"]
                x = np.frombuffer(gray, "u1", 32 * w, offset).reshape(32, w)
                images.append(torch.from_numpy(x.copy()))
                offset += 32 * w
            if (k, i) not in wanted or not images:
                continue
            target = wanted[k, i]
            if not 10 * len(target) <= images[0].shape[1] <= 42 * len(target):
                continue
            data.append((images, target))
        assert offset == len(gray)
    return data


def train(fold, epochs=9):
    torch.set_num_threads(5)
    torch.manual_seed(84261)
    random.seed(84261)
    data = examples(WORK, fold)
    print("fold", fold, len(data), sum(len(t) for _, t in data), flush=True)
    model = CTC().to(memory_format=torch.channels_last)
    model.load_state_dict(
        torch.load(ROOT / "epoch12.pt", weights_only=True, map_location="cpu")
    )
    opt = torch.optim.AdamW(model.parameters(), lr=0.00044)
    duration = time.monotonic()
    batch = 44
    steps = (len(data) + batch - 1) // batch
    sch = torch.optim.lr_scheduler.OneCycleLR(
        opt, 0.00045, epochs=epochs, steps_per_epoch=steps, pct_start=0.13
    )
    # Replay independent synthetic samples with known positions to anchor
    # the geometric heads. No estimated characters are used as real labels.
    synthetic = np.load(ROOT / "ctc0.npz")
    x, y, z = [torch.from_numpy(synthetic[k]) for k in ("x", "y", "z")]
    y = y.long()
    w = torch.ones(N)
    w[0] = 0.22
    w[1] = 0.58
    for epoch in range(epochs):
        items = [(random.choice(xs), t) for xs, t in data]
        random.shuffle(items)
        items.sort(key=lambda p: p[0].shape[1] + random.randrange(80))
        groups = [items[i : i + batch] for i in range(0, len(items), batch)]
        random.shuffle(groups)
        losses = []
        model.train()
        for group in groups:
            lengths = torch.tensor([v.shape[1] // 4 for v, t in group])
            sizes = torch.tensor([len(t) for v, t in group])
            inputs = torch.zeros((len(group), 1, 32, 4 * int(lengths.max())))
            for i, (v, _) in enumerate(group):
                dy = random.choice([-2, -1, 0, 0, 0, 1, 2])
                inputs[i, 0, max(dy, 0) : 32 + min(dy, 0), : v.shape[1]] = v[
                    max(-dy, 0) : 32 - max(dy, 0)
                ]
            inputs *= torch.empty(len(group), 1, 1, 1).uniform_(0.78, 1.2) / 255
            logits = model(inputs)[:, :, :N]
            t = torch.cat([t for _, t in group])
            ctc = (
                F.ctc_loss(
                    logits.log_softmax(2).transpose(0, 1),
                    t,
                    lengths,
                    sizes,
                    zero_infinity=True,
                    reduction="none",
                )
                / sizes
            )
            # Weight low-coverage crops less without using an OCR prediction to
            # choose the target sequence.
            loss = torch.log1p(ctc).mean()
            ids = torch.randint(0, len(x), (24,))
            v = model(x[ids, None].float() / 255)
            clas = F.cross_entropy(
                v[:, :, :N].reshape(-1, N), y[ids].flatten(), weight=w
            )
            loc = z[ids]
            geom = (
                ((v[:, :, N:] - loc[:, :, :2]) ** 2).sum(2) * loc[:, :, 2]
            ).sum() / loc[:, :, 2].sum().clamp(min=1)
            opt.zero_grad(set_to_none=True)
            obj = loss + 0.34 * clas + 1.4 * geom
            obj.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 5)
            opt.step()
            sch.step()
            losses.append(float(ctc.detach().mean()))
        print(
            fold,
            epoch,
            round(float(np.mean(losses)), 4),
            round(time.monotonic() - duration, 1),
            flush=True,
        )
    torch.save(model.state_dict(), ROOT / f"pen-{fold}.pt")
    with torch.no_grad():
        print(fold, export(CTC(), f"pen-{fold}.pt", 16, f"pen-{fold}"), flush=True)


if __name__ == "__main__":
    for f in sys.argv[1:]:
        train(int(f))
