from long_eval import *


def measure():
    torch.set_num_threads(5)
    param = (0.125, 1.0, 0.0, 3.5)
    results = {}
    for key in ["cv", "base"]:
        y, z, C, Z, f = build_cases(key, "test", param)
        p, g, _ = evidence(LM(), Cloze(), LongCloze(), C, Z, f["text"])
        results[key] = stat(
            {
                "image": C[4][:, 0],
                "joint": choose(weighted(p, (0.5, 0)), C[4]),
                "given": choose(weighted(g, (0.3, 0.2)), C[4]),
            },
            y,
        )
        print(
            key,
            {k: [s["correct"] for s in r.values()] for k, r in results[key].items()},
            flush=True,
        )
    for key in ["tomoe", "noto", "yomogi", "KleeOne", "BIZUDGothic", "reject", "fold5"]:
        y, z, w = full_view(key, param)
        results[key] = [len(y), int((z.argmax(1) == y).sum()), int((w.argmax(1) == y).sum())]
        print(key, results[key], flush=True)
    Path("results/balanced.json").write_text(json.dumps(results, indent=2) + "\n")


if __name__ == "__main__":
    measure()
