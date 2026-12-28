"""Precompute image scores for held-out surrounding printed glyphs with exactly the same fold as the target."""

from visual import *
from score import candidates
import second
from dataset import sample32
from importlib import reload
import visual as v


def model_pair(variant, folder=Path("models")):
    # For each image both feature paths are active. No script or correct class is an input.
    import net

    keep = (v.net, v.fixed, net.net, net.fixed)
    m1, q1 = restore(variant, folder)
    second.install()
    m2, q2 = restore("hi_" + (variant[4:] if variant.startswith("fold") else "base"), folder)
    v.net, v.fixed, net.net, net.fixed = keep
    return (m1, q1), (m2, q2)


def pair_response(pair, x, views=9, wrap=True):
    out = []
    for model, q in pair:
        a = module(model, x, views).mean(0) @ project(q, wrap)[:93].T * 0.42
        out.append(a[:, :92] - a[:, 92:93])
    return np.stack(out)


def cache_borders(root):
    torch.set_num_threads(6)
    cases = np.concatenate(
        [np.load("cache/windows_" + k + ".npz")["who"].reshape(-1) for k in ("valid", "test")]
    )
    index = np.unique(cases[cases >= 1820]) - 1820
    x = np.load(root / "noto.npz")["x"][index]
    h = np.load(root / "fast_noto.npy")[index]
    x = np.stack(list(map(sample32, x)))
    print("Unique printed labels", len(index), flush=True)
    for key in ["base"] + ["fold" + str(i) for i in range(5)]:
        pair = model_pair(key)
        out = pair_response(pair, x)
        np.savez("cache/border_" + key + ".npz", index=index, base=h, d=out)
        print(key, out.shape, flush=True)


def general(root):
    torch.set_num_threads(6)
    m, q = model_pair("fold5")[1]
    for key in ["tomoe", "noto", "yomogi", "KleeOne", "BIZUDGothic", "reject"]:
        x = np.load(root / (key + ".npz"))["x"]
        x = np.stack(list(map(sample32, x)))
        a = module(m, x, 9).mean(0) @ project(q)[:93].T * 0.42
        np.save("cache/hi_general_" + key + ".npy", a[:, :92] - a[:, 92:93])
        print("external", key, flush=True)


if __name__ == "__main__":
    path = Path(sys.argv[1])
    cache_borders(path)
    general(path)
