"""A small fully power-coded center-character predictor with four neighboring characters."""

from dataset import *
from textfit import START, END, UNK, V, mapping, corpus
from net import nn, torch, F, encode, decode, ema, TABLE, copy, math, time
from visual import project


# Classes include all 181 kana, 1 other. The original image readout still scores every class.
def qcodes():
    return np.random.default_rng(112020).integers(32, 127, (19, 320), dtype="u1")


def build_text():
    rows = corpus()[0]
    # Two context characters on either side. No center in the input.
    # Use explicit sentence boundaries.
    mats = []
    for _, s in rows:
        if len(s) < 2:
            continue
        mats.extend([START, START])
        mats.extend(mapping.get(c, UNK) for c in s)
        mats.extend([END, END])
    windows = np.lib.stride_tricks.sliding_window_view(np.asarray(mats, dtype="i2"), 5)
    windows = windows[windows[:, 2] < 6540]
    rng = np.random.default_rng(566)
    target = np.maximum(0, windows[:, 2].astype(int) - 6358)
    probs = np.bincount(target, minlength=182)
    # More attention to less frequent kana in this limited training budget.
    rate = np.minimum(1.0, (32000 / np.maximum(probs, 1)) ** 0.68)
    chosen = rng.uniform(size=len(target)) < rate[target]
    train = windows[chosen]
    print(len(windows), len(train), sum(target > 0), flush=True)
    np.save("cache/windows_train.npy", train)


class Masked(nn.Module):
    def __init__(self):
        super().__init__()
        self.embed = nn.Embedding(V, 40)
        self.blocks = nn.Sequential(
            nn.Linear(160, 192),
            nn.BatchNorm1d(192),
            nn.GELU(),
            nn.Dropout(0.1),
            nn.Linear(192, 320),
            nn.BatchNorm1d(320),
        )
        self.register_buffer("out", torch.from_numpy(project(qcodes())[:182].copy()).float())

    def forward(self, x):
        return self.blocks(self.embed(x).flatten(1)) @ self.out.T * 0.22


def fit():
    torch.set_num_threads(5)
    torch.manual_seed(929)
    train = torch.tensor(np.load("cache/windows_train.npy"), dtype=torch.long)
    x = train[:, [0, 1, 3, 4]]
    y = (train[:, 2] - 6358).clamp_(min=0)
    prior = np.bincount(y.numpy(), minlength=182) + 1
    m = Masked().train()
    avg = copy.deepcopy(m).eval()
    opt = torch.optim.AdamW(
        [
            {"params": m.embed.parameters(), "lr": 0.02},
            {"params": m.blocks.parameters(), "lr": 0.003},
        ],
        weight_decay=0.007,
    )
    n = 5200
    t = time.time()
    for i in range(n):
        r = min(1, (i + 5) / 100) * (0.06 + 0.94 * 0.5 * (1 + math.cos(math.pi * i / n)))
        for g, v in zip(opt.param_groups, [0.02, 0.003]):
            g["lr"] = r * v
        pick = torch.randint(len(x), (640,))
        inp = x[pick]
        truth = y[pick]
        if i % 3 != 0:
            inp[torch.rand(inp.shape) < 0.043] = UNK
        pred = m(inp)
        loss = F.cross_entropy(pred, truth, label_smoothing=0.008)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        opt.step()
        ema(avg, m, i)
        if i % 500 == 499:
            print(
                i + 1,
                round(loss.item(), 3),
                round((pred.argmax(1) == truth).float().mean().item(), 3),
                round(time.time() - t, 1),
                flush=True,
            )
    weights = {"q": qcodes(), "prior": np.log(prior / prior.sum()).astype("f")}
    # Fold batch normalization and then map each ten coefficients to modular seed codes.
    for k in ["e", "0", "4"]:
        if k == "e":
            w = avg.embed.weight.detach().numpy().T.copy()
        else:
            t, b = avg.blocks[int(k) : int(k) + 2]
            s = b.weight.detach() / (b.running_var + b.eps).sqrt()
            w = (t.weight.detach() * s[:, None]).numpy()
            weights[k + "b"] = (b.bias.detach() + (t.bias.detach() - b.running_mean) * s).numpy()
        q, g, s = encode(w, k, 10)
        weights.update({k + "q": q, k + "g": g, k + "s": s})
    np.savez("models/cloze.npz", **weights)
    print("bytes", Path("models/cloze.npz").stat().st_size)


class Cloze:
    def __init__(self, wrap=True, folder=Path("models")):
        with np.load(folder / "cloze.npz") as d:

            def W(k, sz):
                return torch.tensor(decode(d[k + "q"], d[k + "g"], d[k + "s"], sz, k))

            self.embedding = W("e", (40, V)).T.contiguous()
            self.w1 = W("0", (192, 160))
            self.b1 = torch.tensor(d["0b"])
            self.w2 = W("4", (320, 192))
            self.b2 = torch.tensor(d["4b"])
            self.out = project(d["q"], wrap)[:182]
            self.prior = d["prior"]

    @torch.inference_mode()
    def __call__(self, ctx, alpha=0.7):
        f = self.embedding[torch.tensor(ctx, dtype=torch.long)].flatten(1)
        t = F.gelu(F.linear(f, self.w1, self.b1))
        h = F.linear(t, self.w2, self.b2).numpy()
        logits = 0.22 * (h @ self.out.T)
        return logits - alpha * self.prior

    def boost(self, ctx, c, alpha=0.7):
        r = self(ctx, alpha)
        j = np.where((c >= 6359) & (c < 6540), c - 6358, 0)
        a = np.take_along_axis(r, j, axis=1)
        return np.maximum(-12.0, a - a.max(1, keepdims=True))


if __name__ == "__main__":
    build_text()
    fit()
