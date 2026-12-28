from visual import *


def merge(z, d, slot=0.15, scale=1.6, shift=0.3, limit=5.2):
    # The within-kana margin and the group-level evidence use different scales.
    k = z[:, ids]
    internal = k * slot + d
    gap = np.clip(scale * d.max(1, keepdims=True) + shift, -4.0, limit)
    z[:, ids] = internal - internal.max(1, keepdims=True) + k.max(1, keepdims=True) + gap
    return z


def get(key, views=9):
    if key in ["base", "cv", "fold5"]:
        y, h, f = inputs(key, views)
        t = f @ project(fixed()[0])[:93].T * 0.42
        d = t[:, :92] - t[:, 92:93]
    else:
        g = np.load("cache/general_" + key + ".npz")
        y, h, d = g["y"], g["base"], g["delta"]
    z = h @ main_head().astype("f").T
    return y, z, d


def candidates(z, k=12):
    top = np.argpartition(z, -k, axis=1)[:, -k:]
    v = np.take_along_axis(z, top, 1)
    order = np.argsort(-v, axis=1)
    return np.take_along_axis(top, order, 1), np.take_along_axis(v, order, 1)


def evaluate(keys):
    for key in keys:
        y, z, d = get(key)
        p = z.argmax(1)
        m = merge(z, d)
        yhat = m.argmax(1)
        print(
            key,
            "before",
            sum(y == p),
            "after",
            sum(y == yhat),
            "split",
            np.sum(y[:920] == yhat[:920]),
            np.sum(y[920:] == yhat[920:]),
            "kanji",
            np.sum((y == yhat) & (y < 6359)),
            flush=True,
        )
        top, v = candidates(m, 24)
        np.savez("cache/score_" + key + ".npz", y=y, before=p, c=top, z=v)


if __name__ == "__main__":
    evaluate(
        sys.argv[1:]
        or ["cv", "base", "noto", "tomoe", "yomogi", "KleeOne", "BIZUDGothic", "fold5", "reject"]
    )
