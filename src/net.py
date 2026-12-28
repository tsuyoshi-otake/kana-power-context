from dataset import *
from power import TABLE, encode, decode, powers
import torch
from torch import nn
from torch.nn import functional as F
import copy, math, time


def conv(a, b, k=3, s=1, p=1):
    return nn.Sequential(nn.Conv2d(a, b, k, s, p, bias=False), nn.BatchNorm2d(b), nn.ReLU())


def fixed():
    # A source byte selects ten weights. 92 kana plus a common comparison score.
    rng = np.random.default_rng(54195)
    seeds = rng.integers(33, 127, (10, 384), dtype="u1")
    t = TABLE[seeds].transpose(0, 2, 1).reshape(100, 384)[:93]
    return seeds, torch.tensor(-t.copy())


def net():
    return nn.Sequential(
        conv(1, 24, 5, 2, 2),
        conv(24, 32),
        nn.MaxPool2d(2),
        conv(32, 48),
        conv(48, 64),
        nn.MaxPool2d(2),
        conv(64, 72, 3, 1, 0),
        nn.Flatten(),
        nn.Dropout(0.14),
        nn.Sequential(nn.Linear(288, 384, bias=False), nn.BatchNorm1d(384), nn.ReLU()),
    ).to(memory_format=torch.channels_last)


def augment(a, gain):
    n = len(a)
    x = a[:, None, :, :].float() / 255.0
    r = torch.rand(n, 10) * 2 - 1
    t = torch.empty(n, 2, 3)
    t[:, 0, 0] = 1 + gain * r[:, 0] * 0.14
    t[:, 1, 1] = 1 + gain * r[:, 1] * 0.14
    t[:, 0, 1] = gain * (r[:, 2] * 0.19 + r[:, 3] * 0.15)
    t[:, 1, 0] = gain * (-r[:, 2] * 0.19 + r[:, 4] * 0.07)
    t[:, 0, 2] = gain * 0.107 * r[:, 5]
    t[:, 1, 2] = gain * 0.107 * r[:, 6]
    m = n // 3
    x[:m] += (F.max_pool2d(x[:m], 3, 1, 1) - x[:m]) * (r[:m, 7] + 1).view(-1, 1, 1, 1) * 0.34
    x[m : 2 * m] -= (
        (x[m : 2 * m] + F.max_pool2d(-x[m : 2 * m], 3, 1, 1))
        * (r[m : 2 * m, 7] + 1).view(-1, 1, 1, 1)
        * 0.25
    )
    x = F.grid_sample(x, F.affine_grid(t, x.shape, align_corners=False), align_corners=False)
    return (x * (1 + r[:, 8, None, None, None] * 0.12)).clamp_(0, 1)


def balanced(x, y):
    yy = np.unique(y)
    groups = [np.flatnonzero(y == v) for v in yy]
    table = np.zeros((len(yy), max(map(len, groups))), int)
    for i, grp in enumerate(groups):
        table[i, : len(grp)] = grp
    ids = torch.from_numpy(table)
    lengths = torch.tensor(list(map(len, groups)))
    data = torch.from_numpy(x)
    labs = torch.from_numpy(y).long()

    def sample(n):
        c = torch.randint(0, len(yy), (n,))
        j = ids[c, (torch.rand(n) * lengths[c]).long()]
        return data[j], labs[j]

    return sample


def sampler(name, fold=None):
    f = np.load(f"cache/{name}.npz")
    y = np.array([chidx.get(labels[i], 92) for i in f["y"]])
    mask = (
        np.load(f"cache/{name}_keep.npy") if name in ["fonts", "extra"] else np.ones(len(y), bool)
    )
    if name == "omni":
        assert fold is not None
        mask = np.arange(len(y)) % 20 // 4 != fold
    return balanced(f["small"][mask], y[mask])


def backgrounds():
    x = np.load("cache/train_print.npy")
    real = x[:, ids].reshape(-1, 32, 32)
    types = np.tile(np.arange(92), len(x))
    kana = np.setdiff1d(np.arange(6359, 6540), ids)
    kanji = x[:, :6359].reshape(-1, 32, 32)
    close = x[:, kana].reshape(-1, 32, 32)

    def sample(n):
        m = n // 2
        return torch.from_numpy(
            np.concatenate(
                [
                    kanji[torch.randint(len(kanji), (m,)).numpy()],
                    close[torch.randint(len(close), (n - m,)).numpy()],
                ]
            )
        ), torch.full((n,), 92)

    return balanced(real, types), sample


@torch.no_grad()
def ema(avg, m, i):
    beta = min(0.966, (i + 1) / (i + 4))
    torch._foreach_lerp_(list(avg.parameters()), list(m.parameters()), 1 - beta)
    for a, b in zip(avg.buffers(), m.buffers()):
        if torch.is_floating_point(a):
            a.lerp_(b, 1 - beta)


def train(m, stages, steps, rate, tag):
    m.train()
    avg = copy.deepcopy(m).eval()
    optim = torch.optim.AdamW(m.parameters(), lr=rate, weight_decay=0.023, foreach=True)
    w = fixed()[1]
    t0 = time.time()
    for i in range(steps):
        prog = i / steps
        optim.param_groups[0]["lr"] = (
            rate
            * min(1, (i + 5) / min(80, 0.1 * steps))
            * (0.045 + 0.955 * 0.5 * (1 + math.cos(math.pi * prog)))
        )
        x, y = zip(*[s(n) for s, n in stages])
        x, y = torch.cat(x), torch.cat(y)
        order = torch.randperm(len(y))
        x, y = x[order], y[order]
        a = m(augment(x, 1 if prog < 0.85 else 0.7))
        z = (a @ w.T) * 0.42
        loss = F.cross_entropy(z, y, label_smoothing=0.018)
        optim.zero_grad(set_to_none=True)
        loss.backward()
        optim.step()
        ema(avg, m, i)
        if (i + 1) % 200 == 0 or i + 1 == steps:
            print(
                tag,
                i + 1,
                round(loss.item(), 4),
                round((z.argmax(1) == y).float().mean().item(), 4),
                round(time.time() - t0, 2),
                flush=True,
            )
    torch.save(avg.state_dict(), f"cache/{tag}.pt")
    return avg


def main():
    torch.set_num_threads(int(os.environ.get("T", 5)))
    torch.manual_seed(54195)
    f = sampler("fonts")
    e = sampler("extra")
    p, b = backgrounds()
    if "base" in sys.argv:
        train(net(), [(e, 92), (f, 24), (p, 12), (b, 32)], 1700, 0.0035, "base")
    for v in sys.argv[1:]:
        if not v.isnumeric():
            continue
        k = int(v)
        torch.manual_seed(4101 + k)
        m = net()
        m.load_state_dict(torch.load("cache/base.pt", weights_only=True))
        o = sampler("omni", k)
        train(m, [(o, 96), (e, 24), (f, 8), (p, 8), (b, 24)], 420, 0.0017, f"fold{k}")


if __name__ == "__main__":
    main()
