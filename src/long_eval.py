from tune import *
from longer import LongCloze
from sequence import sequence
from experiment import SETTING, stat
import csv


def build_cases(key, part, params=PARAM):
    y, z, w = full_view(key, params)
    c, v = candidates(w, 48)
    win = np.load("cache/long_" + part + ".npz")
    fonts = (
        [border("base", params, "extra_")]
        if key == "base"
        else [border("fold" + str(i), params, "extra_") for i in range(5)]
    )
    C, Z = window_candidates(c, v, win, fonts, 10)
    ca = list(C.transpose(1, 0, 2))
    va = list(Z.transpose(1, 0, 2))
    ca[4] = c
    va[4] = v
    return y, z, ca, va, win


def evidence(lm, cl, lo, C, Z, gt, setting=SETTING):
    c = C[4]
    v = Z[4]
    val, path = sequence(lm, C, Z, setting)
    ctx = gt[:, [2, 3, 5, 6]]
    known = masked_guess(lm, ctx, c, v, setting)
    ids = [0, 1, 2, 3, 5, 6, 7, 8]
    return (
        (val, cl.boost(path[:, [2, 3, 5, 6]], c, 0.95), lo.boost(path[:, ids], c, 0.95)),
        (known, cl.boost(ctx, c, 0.95), lo.boost(gt[:, ids], c, 0.95)),
        path,
    )


def weighted(rows, coeff):
    v, a, b = rows
    return v + coeff[0] * a + coeff[1] * b


def valid():
    torch.set_num_threads(4)
    y, z, C, Z, f = build_cases("cv", "valid")
    lm = LM()
    cl = Cloze()
    lo = LongCloze()
    p, g, path = evidence(lm, cl, lo, C, Z, f["text"])
    for a in [0, 0.2, 0.3, 0.5]:
        for b in [0, 0.2, 0.3, 0.5, 0.65]:
            print(
                a,
                b,
                counts([choose(weighted(g, (a, b)), C[4]), choose(weighted(p, (a, b)), C[4])], y),
                flush=True,
            )


if __name__ == "__main__":
    valid()


def final(key):
    # Pre-selected on the validation sentences. Joint and supplied-context modes differ.
    torch.set_num_threads(4)
    y, base, C, Z, f = build_cases(key, "test")
    c = C[4]
    p, g, path = evidence(LM(), Cloze(), LongCloze(), C, Z, f["text"])
    out = {
        "original": base.argmax(1),
        "image": c[:, 0],
        "viterbi": choose(p[0], c),
        "joint": choose(weighted(p, (0.5, 0)), c),
        "given": choose(weighted(g, (0.3, 0.2)), c),
    }
    out["joint_top5"] = np.take_along_axis(c, np.argsort(-weighted(p, (0.5, 0)), axis=1)[:, :5], 1)
    p0, g0, _ = evidence(LM(False), Cloze(False), LongCloze(False), C, Z, f["text"])
    out["joint_unwrapped"] = choose(weighted(p0, (0.5, 0)), c)
    out["given_unwrapped"] = choose(weighted(g0, (0.3, 0.2)), c)
    results = stat(out, y)
    print(key, {k: [v["correct"] for v in row.values()] for k, row in results.items()}, flush=True)
    Path(f"results/long_{key}.json").write_text(json.dumps(results, indent=2) + "\n")
    with open(f"results/long_{key}.csv", "w", encoding="utf-8-sig", newline="") as file:
        w = csv.writer(file)
        keys = [k for k, v in out.items() if v.ndim == 1]
        w.writerow(["ID", "fold", "sentence_ID", "center_index", "truth", *keys, "joint_top5"])
        for i, uid in enumerate(np.load("cache/omni.npz")["ids"]):
            w.writerow(
                [
                    uid,
                    i % 20 // 4 if key == "cv" else "unseen",
                    *f["ref"][i],
                    labels[y[i]],
                    *[labels[out[k][i]] for k in keys],
                    "".join(labels[q] for q in out["joint_top5"][i]),
                ]
            )
