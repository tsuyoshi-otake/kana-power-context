from visual import *


# The old cached arrays can be regenerated with the matching model and images.
def main():
    torch.set_num_threads(4)
    m, q = restore("fold5")
    root = Path(sys.argv[1])
    scores = {}
    for name in ["tomoe", "noto", "yomogi", "KleeOne", "BIZUDGothic", "reject"]:
        f = np.load(root / (name + ".npz"))
        x = f["x"]
        y = f["y"]
        a = np.stack(list(map(sample32, x)))
        v = module(m, a, 9).mean(0)
        h = np.load(root / f"fast_{name}.npy")
        z = h @ main_head().astype("f").T
        t = v @ project(q)[:93].T * 0.42
        np.savez("cache/general_" + name + ".npz", delta=t[:, :92] - t[:, 92:93], y=y, base=h)
        kanji = y < 6359
        ans = {}
        for k in [0, 1, 2, 3, 5, 8]:
            zz = z.copy()
            zz[:, ids] += k * (t[:, :92] - t[:, 92:93])
            ok = zz.argmax(1) == y
            ans[k] = (int(ok.sum()), int(ok[kanji].sum()))
        scores[name] = dict(n=len(y), nkanji=int(kanji.sum()), hits=ans)
        print(name, scores[name], flush=True)
    Path("results/tradeoff.json").write_text(json.dumps(scores, indent=2) + "\n")


if __name__ == "__main__":
    main()
