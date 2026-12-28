"""Viterbi over 5-position windows. The center is an unlabelled image, with all 6541 classes scored."""

from dataset import *
from language import LM
from textfit import START, END, UNK


def window_candidates(c, z, windows, fonts, k=10):
    # Punctuation, padding and unsupported symbols are markers. All representable neighbors are recognized from pixels.
    n = len(c)
    who = windows["who"]
    C = np.repeat(windows["text"][:, :, None], k, axis=2)
    Z = np.full((n, who.shape[1], k), -1.0e6)
    Z[:, :, 0] = 0
    close = (who >= 0) & (who < 1820)
    C[close] = c[who[close], :k]
    Z[close] = z[who[close], :k]
    for fold, ft in enumerate(fonts):
        mask = (who >= 1820) & (np.arange(n)[:, None] % 20 // 4 == fold)
        if len(fonts) == 1:
            mask = who >= 1820
        C[mask] = ft[0][who[mask] - 1820, :k]
        Z[mask] = ft[1][who[mask] - 1820, :k]
    Z -= Z.max(2, keepdims=True)
    return C, Z


def terms(lm, C, idx):
    a, b, c = C[:, idx : idx + 3].transpose(1, 0, 2)
    return lm.conditional(a[:, :, None, None], b[:, None, :, None], c[:, None, None, :]).astype("f")


def decode_batch(lm, C, Z, settings):
    # Exact DP on retained hypotheses. No score from a known target.
    assert C.shape == Z.shape and C.shape[1] == 5
    result = []
    for start in range(0, len(C), 128):
        c = C[start : start + 128]
        z = Z[start : start + 128]
        t = [terms(lm, c, j) for j in range(3)]
        prior = np.log(lm.p[c])
        best = []
        for weight, penalty in settings:
            v = z - weight * penalty * prior
            # Eliminate the leftmost and rightmost positions in the chain.
            left = np.max(v[:, 0, :, None, None] + weight * t[0], axis=1) + v[:, 1, :, None]
            right = np.max(v[:, 4, None, None, :] + weight * t[2], axis=3) + v[:, 3, None, :]
            joint = left[:, :, :, None] + right[:, None, :, :] + weight * t[1]
            score = joint.max((1, 3)) + v[:, 2, :]
            best.append(c[np.arange(len(c)), 2, score.argmax(1)])
        result.append(np.stack(best))
    return np.concatenate(result, axis=1)


def known(lm, C, Z, context, settings):
    ctx = context[:, [0, 1, 3, 4]]
    score = lm.neighbor(ctx, C)
    p = np.log(lm.p[C])
    return np.stack(
        [
            C[np.arange(len(C)), (Z + weight * (score - penalty * p)).argmax(1)]
            for weight, penalty in settings
        ]
    )


def counts(p, y):
    return [(int((row[:920] == y[:920]).sum()), int((row[920:] == y[920:]).sum())) for row in p]


if __name__ == "__main__":
    d = np.load("cache/score_cv.npz")
    o = np.load("cache/score_noto.npz")
    lm = LM()
    win = np.load("cache/windows_valid.npz")
    settings = [(i, j) for i in [0.2, 0.4, 0.6, 0.8, 1.0, 1.3, 1.7] for j in [0, 0.5, 1]]
    c, z, y = d["c"], d["z"], d["y"]
    C, Z = window_candidates(c, z, win, [(o["c"], o["z"])], 8)
    for w, a, b in zip(
        settings,
        counts(known(lm, c, z, win["text"], settings), y),
        counts(decode_batch(lm, C, Z, settings), y),
    ):
        print(w, a, b)
