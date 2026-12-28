"""All classes are scored on every image. The extra 93-way readout is a shared signed correction."""

from net import *
from power import load_model
from cache_net import make_session, logits


def freeze(tag, banks=10):
    m = net().eval()
    m.load_state_dict(torch.load("cache/" + tag + ".pt", weights_only=True))
    d = {"seed": fixed()[0]}
    for i, a in enumerate(m):
        if not isinstance(a, nn.Sequential):
            continue
        t, b = a[:2]
        k = str(i)
        scale = b.weight.detach() / (b.running_var + b.eps).sqrt()
        w = (
            (t.weight.detach() * scale.reshape((-1,) + (1,) * (t.weight.ndim - 1)))
            .contiguous()
            .numpy()
        )
        ids0, g, s = encode(w, k, banks)
        d[k + "q"] = ids0
        d[k + "g"] = g
        d[k + "s"] = s
        d[k + "b"] = (b.bias.detach() - b.running_mean * scale).numpy()
    np.savez("models/" + tag + ".npz", **d)


def restore(tag, folder=Path("models")):
    m = net().eval()
    with np.load(folder / (tag + ".npz")) as d:
        for i, a in enumerate(m):
            if not isinstance(a, nn.Sequential):
                continue
            t = a[0]
            k = str(i)
            arr = decode(d[k + "q"], d[k + "g"], d[k + "s"], tuple(t.weight.shape), k)
            t.weight = nn.Parameter(torch.from_numpy(arr), requires_grad=False)
            t.bias = nn.Parameter(torch.from_numpy(d[k + "b"]), requires_grad=False)
            a[1] = nn.Identity()
        seed = d["seed"]
    return m.eval(), seed


def project(seed, wrap=True):
    if wrap:
        raw = np.ldexp(powers().astype(float), -63)
    else:
        raw = np.ldexp(np.array([[i**j for j in range(11, 21)] for i in range(256)], float), -63)
    return -raw[seed].transpose(0, 2, 1).reshape(-1, seed.shape[1])


@torch.inference_mode()
def module(m, x, views=1):
    vec = []
    for a in torch.from_numpy(x).split(256):
        a = a[:, None, :, :].float() / 255.0
        shifts = [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1), (1, -1), (1, 1), (-1, 1), (-1, -1)][
            :views
        ]
        t = torch.stack([torch.roll(a, (i, j), (-2, -1)) for i, j in shifts])
        # All samples have a margin. Zero out the new border explicitly.
        for k, (i, j) in enumerate(shifts):
            if i:
                t[k, :, :, 0 if i == 1 else -1, :] = 0
            if j:
                t[k, :, :, :, 0 if j == 1 else -1] = 0
        vec.append(m(t.flatten(0, 1)).reshape(len(shifts), len(a), -1).numpy())
    return np.concatenate(vec, axis=1)


def main_head():
    return project(np.load("models/power_ascii.npz")["readout"])[:6541]


def visual_scores(h, vec, seed, k=1.0, offset=0.0, wrap=True):
    # Add the kana response minus the learned counter-score to the original signed score.
    z = h @ main_head().T
    delta = vec @ project(seed, wrap)[:93].T * 0.42
    z[:, ids] += k * (delta[:, :92] - delta[:, 92:93] - offset)
    return z


def split():
    return np.arange(1820) % 20 // 4


def cache_visual():
    om = np.load("cache/omni.npz")
    sess = make_session(load_model("models/power_ascii.npz"), 4)
    for name in ["omni", "outside"]:
        x = om["x"] if name == "omni" else np.load("cache/outside.npz")["x"]
        np.save("cache/" + name + "_base.npy", logits(sess, x))
    del sess
    torch.set_num_threads(4)
    for tag in ["base"] + ["fold" + str(i) for i in range(6)]:
        freeze(tag)
        m, q = restore(tag)
        f = tag[-1]
        x = (
            om["small"]
            if tag == "base"
            else np.load("cache/outside.npz")["small"]
            if f == "5"
            else om["small"][split() == int(f)]
        )
        v = module(m, x, 9)
        np.save("cache/v_" + tag + ".npy", v)
        print(tag, v.shape, Path("models/" + tag + ".npz").stat().st_size, flush=True)


def inputs(key, v=9):
    if key == "cv":
        z = np.zeros((1820, 384), "f")
        for f in range(5):
            z[split() == f] = np.load("cache/v_fold%d.npy" % f)[:v].mean(0)
    else:
        z = np.load("cache/v_" + key + ".npy")[:v].mean(0)
    s = "outside" if key == "fold5" else "omni"
    y = np.load("cache/" + s + ".npz")["y"]
    h = np.load("cache/" + s + "_base.npy")
    return y, h, z


def analyze(key, views):
    y, h, z = inputs(key, views)
    orig = h @ main_head().T
    t = z @ project(fixed()[0])[:93].T * 0.42
    delta = t[:, :92] - t[:, 92:93]

    def hits(p):
        return str((p[:920] == y[:920]).sum()) + "+" + str((p[920:] == y[920:]).sum())

    print(
        key,
        views,
        "before",
        hits(orig.argmax(1)),
        "increment only",
        hits(ids[t[:, :92].argmax(1)]),
        "maxinc",
        np.round(np.percentile(delta.max(1), [0, 5, 50, 95, 100]), 2),
    )
    for k in [0.5, 1, 1.5, 2, 3, 5, 8]:
        scores = orig.copy()
        scores[:, ids] += k * delta
        print(k, hits(scores.argmax(1)), end="  ")
    print("")


if __name__ == "__main__":
    cache_visual()
    for key in ["base", "cv", "fold5"]:
        for v in (1, 9):
            analyze(key, v)
