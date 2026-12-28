from combined import *
from decode import dp, posterior
from functools import lru_cache

PARAM = (0.125, 1.8, 2.5, 7.6)


def full_view(key="cv", params=PARAM, views=9):
    y, z, d = get(key, views)
    if key in ("base", "cv", "fold5"):
        h = extra_vec(key, views)
    else:
        h = np.load(f"cache/hi_general_{key}.npy")
    d = 0.5 * d + 0.5 * h
    return y, z, fuse(z, d, *params)


@lru_cache(maxsize=12)
def border(key, params=PARAM, prefix=""):
    g = np.load("cache/" + prefix + "border_" + key + ".npz")
    m = fuse(g["base"] @ main_head().astype("f").T, g["d"].mean(0), *params)
    idx = g["index"]
    k = 20
    c = np.zeros((6540, k), int)
    z = np.zeros((6540, k), "f")
    c[idx], z[idx] = candidates(m, k)
    return c, z


def windows(key, c, z, part="valid", k=8, params=PARAM):
    data = np.load("cache/windows_" + part + ".npz")
    fonts = (
        [border("base", params)]
        if key == "base"
        else [border("fold" + str(i), params) for i in range(5)]
    )
    C, Z = window_candidates(c, z, data, fonts, k)
    return C, Z, data["text"][:, [0, 1, 3, 4]]


def valid():
    y, z, m = full_view()
    c, v = candidates(m, 48)
    C, Z, ctx = windows("cv", c, v, "valid", 10)
    settings = [(r, b) for r in [0.3, 0.45, 0.6, 0.75, 0.9] for b in [0.5, 0.8, 1.0]]
    for path in ["language", "lex"]:
        lm = LM(file="models/" + path + ".npz")
        known = posterior(lm, c, v, ctx, settings)
        joint = dp(lm, C, Z, c, v, settings)
        for p, h, t in zip(settings, counts(known, y), counts(joint, y)):
            print(path, p, h, t, flush=True)


if __name__ == "__main__":
    valid()
