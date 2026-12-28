"""Frozen protocol. The scoring functions receive candidates, scores and context, never the center label."""

from tune import *
import csv

SETTING = (0.4, 0.8)
CLOZE_WEIGHT = 0.5
PRIOR = 0.95


def infer(lm, cl, C, Z, c, v, ctx):
    known0 = masked_guess(lm, ctx, c, v, SETTING)
    scores, path = marginal(lm, C, Z, c, v, *SETTING)
    out = {
        "image": c[:, 0],
        "predicted_trigram": choose(scores, c),
        "given_trigram": choose(known0, c),
    }
    known = known0 + CLOZE_WEIGHT * cl.boost(ctx, c, PRIOR)
    joint = scores + CLOZE_WEIGHT * cl.boost(path, c, PRIOR)
    out["predicted"] = choose(joint, c)
    out["given"] = choose(known, c)
    out["predicted5"] = np.take_along_axis(c, np.argsort(-joint, axis=1)[:, :5], 1)
    return out


def stat(out, y):
    ans = {}
    for k, row in out.items():
        ok = (row == y) if row.ndim == 1 else (row == y[:, None]).any(1)
        ans[k] = {}
        for key, mask in [("hiragana", slice(0, 920)), ("katakana", slice(920, None))]:
            a = ok[mask]
            ans[k][key] = {"n": len(a), "correct": int(a.sum()), "top": float(a.mean())}
    return ans


def run(key):
    y, z, m = full_view(key)
    c, v = candidates(m, 48)
    C, Z, ctx = windows(key, c, v, "test", 10)
    assert np.array_equal(C[:, 2], c[:, :10])
    out = infer(LM(), Cloze(), C, Z, c, v, ctx)
    out["original"] = z.argmax(1)
    trial = infer(LM(wrap=False), Cloze(wrap=False), C, Z, c, v, ctx)
    for t in ["predicted", "given", "predicted_trigram"]:
        out[t + "_unwrapped"] = trial[t]
    res = stat(out, y)
    f = np.load("cache/omni.npz")
    win = np.load("cache/windows_test.npz")
    with open(
        "results/" + key + "_predictions.csv", "w", encoding="utf-8-sig", newline=""
    ) as stream:
        file = csv.writer(stream)
        cols = [k for k, r in out.items() if r.ndim == 1]
        file.writerow(["id", "fold", "sentence_id", "center_index", "target", *cols, "joint_top5"])
        for i, (uid, (sent, idx)) in enumerate(zip(f["ids"], win["ref"])):
            file.writerow(
                [
                    uid,
                    i % 20 // 4 if key == "cv" else "unseen",
                    sent,
                    idx,
                    labels[y[i]],
                    *[labels[out[k][i]] for k in cols],
                    "".join(labels[j] for j in out["predicted5"][i]),
                ]
            )
    print(key, {name: [v["correct"] for v in rr.values()] for name, rr in res.items()}, flush=True)
    Path("results/" + key + ".json").write_text(json.dumps(res, indent=2) + "\n")


def external():
    out = {}
    for key in ["fold5", "tomoe", "noto", "yomogi", "KleeOne", "BIZUDGothic", "reject"]:
        y, z, m = full_view(key)
        a = z.argmax(1)
        b = m.argmax(1)
        out[key] = {}
        for subset, mask in [
            ("all", np.ones(len(y), bool)),
            ("kanji", y < 6359),
            ("basic", np.isin(y, ids)),
        ]:
            out[key][subset] = [
                int(mask.sum()),
                int((y[mask] == a[mask]).sum()),
                int((y[mask] == b[mask]).sum()),
            ]
        print(key, out[key], flush=True)
        if key == "fold5":
            with open("results/inoue.csv", "w", encoding="utf-8-sig", newline="") as f:
                w = csv.writer(f)
                w.writerow(["id", "truth", "original", "adapted"])
                for photo, t, i, j in zip(np.load("cache/outside.npz")["ids"], y, a, b):
                    w.writerow([photo, labels[t], labels[i], labels[j]])
    Path("results/external.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    torch.set_num_threads(5)
    run("cv")
    run("base")
    external()
