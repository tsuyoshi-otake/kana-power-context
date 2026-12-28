from score import *
import second
from joint import *


def extra_vec(key, views):
    if key == "cv":
        v = np.empty((1820, 384), np.float32)
        for f in range(5):
            v[split() == f] = np.load("cache/hi_vec_%d.npy" % f)[:views].mean(0)
    else:
        name = "5" if key == "fold5" else "base"
        v = np.load("cache/hi_vec_" + name + ".npy")[:views].mean(0)
    a = v @ project(second.seed2()[0])[:93].T * 0.42
    return a[:, :92] - a[:, 92:93]


def fuse(z, d, slot=0.15, scale=1.7, shift=1.2, limit=7):
    return merge(z.copy(), d, slot, scale, shift, limit)


def assess():
    y, z, d = get("cv")
    h = extra_vec("cv", 9)
    s = np.load("cache/score_noto.npz")
    win = np.load("cache/windows_valid.npz")
    lms = [LM(file=n) for n in ["models/language.npz", "models/lex.npz"]]
    settings = [(0.3, 1.0), (0.4, 1.0), (0.5, 1.0), (0.4, 0.65), (0.4, 0.9)]
    for d0 in [d, h, (d + h) * 0.5]:
        for parameters in [
            (0.15, 1.6, 0.3, 5.2),
            (0.15, 2, 1.25, 7.25),
            (0.125, 1.8, 2.5, 7.6),
            (0.04, 2.0, 3.0, 7.5),
        ]:
            w = fuse(z, d0, *parameters)
            c, v = candidates(w, 32)
            C, Z = window_candidates(c, v, win, [(s["c"], s["z"])], 8)
            print(
                parameters,
                counts([c[:, 0]], y),
                "rank8",
                ((c[920:, :8] == y[920:, None]).any(1)).sum(),
                flush=True,
            )
            for lm in lms:
                print(
                    "known",
                    counts(known(lm, c, v, win["text"], settings), y),
                    "joint",
                    counts(decode_batch(lm, C, Z, settings), y),
                    flush=True,
                )


if __name__ == "__main__":
    assess()
