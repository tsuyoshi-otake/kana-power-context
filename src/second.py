"""Complementary higher-resolution features, using an independent seed table."""

import net as a, visual as b
from net import *


def alt():
    return nn.Sequential(
        conv(1, 16),
        nn.MaxPool2d(2),
        conv(16, 32),
        conv(32, 40),
        nn.MaxPool2d(2),
        conv(40, 48),
        conv(48, 64, 3, 1, 0),
        nn.MaxPool2d(2),
        nn.Flatten(),
        nn.Dropout(0.18),
        nn.Sequential(nn.Linear(576, 384, bias=False), nn.BatchNorm1d(384), nn.ReLU()),
    ).to(memory_format=torch.channels_last)


def seed2():
    rng = np.random.default_rng(654131)
    seeds = rng.integers(32, 127, (10, 384), dtype="u1")
    t = TABLE[seeds].transpose(0, 2, 1).reshape(100, 384)[:93]
    return seeds, torch.tensor(-t.copy())


def install():
    a.net = alt
    a.fixed = seed2
    b.net = alt
    b.fixed = seed2


def run():
    install()
    torch.set_num_threads(5)
    torch.manual_seed(9467)
    f = sampler("fonts")
    e = sampler("extra")
    p, neg = backgrounds()
    if "base" in sys.argv:
        train(alt(), [(e, 92), (f, 24), (p, 12), (neg, 32)], 1350, 0.0035, "hi_base")
    for k in sys.argv[1:]:
        if not k.isnumeric():
            continue
        k = int(k)
        torch.manual_seed(7737 + k)
        m = alt()
        m.load_state_dict(torch.load("cache/hi_base.pt", weights_only=True))
        o = sampler("omni", k)
        train(m, [(o, 108), (e, 16), (f, 8), (p, 8), (neg, 20)], 380, 0.0022, f"hi_{k}")


if __name__ == "__main__":
    run()
