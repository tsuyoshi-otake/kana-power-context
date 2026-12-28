from dataset import *
from textfit import START, END, UNK, codes
from aux_cache import model_pair, pair_response
from visual import torch


def expand(key, seed):
    rng = np.random.default_rng(seed)
    old = np.load("cache/windows_" + key + ".npz")
    y = np.load("cache/omni.npz")["y"]
    book = dict(json.loads(Path("cache/text_" + key + ".json").read_text()))
    r = []
    who = []
    for i, (ident, pos) in enumerate(old["ref"]):
        if ident < 0:
            row = [UNK] * 4 + [int(y[i])] + [UNK] * 4
        else:
            row = [START] * 4 + codes(book[ident]).tolist() + [END] * 4
            row = row[pos : pos + 9]
        assert np.array_equal(row[2:7], old["text"][i])
        r.append(row)
        sel = []
        for j, c in enumerate(row):
            if 2 <= j < 7:
                sel.append(old["who"][i, j - 2])
            elif c in y:
                legal = np.where(
                    (y == c)
                    & (np.arange(len(y)) % 20 // 4 == i % 20 // 4)
                    & (np.arange(len(y)) != i)
                )[0]
                sel.append(int(rng.choice(legal)))
            elif c < 6540:
                sel.append(1820 + c)
            else:
                sel.append(-1)
        who.append(sel)
    who = np.array(who)
    print(
        key,
        "hand/print/markers",
        ((who >= 0) & (who < 1820)).sum() - 1820,
        (who >= 1820).sum(),
        (who < 0).sum(),
        flush=True,
    )
    np.savez("cache/long_" + key + ".npz", who=who, text=np.array(r), ref=old["ref"])


def extract(path):
    torch.set_num_threads(3)
    u = np.concatenate(
        [np.load("cache/long_" + k + ".npz")["who"].ravel() for k in ("test", "valid")]
    )
    missing = np.setdiff1d(
        np.unique(u[u >= 1820]) - 1820, np.load("cache/border_base.npz")["index"]
    )
    print("new labels", len(missing), flush=True)
    x = np.stack(list(map(sample32, np.load(path / "noto.npz")["x"][missing])))
    h = np.load(path / "fast_noto.npy")[missing]
    for key in ["base"] + ["fold" + str(i) for i in range(5)]:
        pair = model_pair(key)
        out = pair_response(pair, x)
        f = np.load("cache/border_" + key + ".npz")
        np.savez(
            "cache/extra_border_" + key + ".npz",
            index=np.r_[f["index"], missing],
            base=np.r_[f["base"], h],
            d=np.concatenate([f["d"], out], axis=1),
        )


if __name__ == "__main__":
    expand("valid", 7301)
    expand("test", 7302)
    extract(Path(sys.argv[1]))
