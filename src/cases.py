"""Controlled synthetic windows. No neighboring glyph uses the center image. No labels sent to decoder."""

from dataset import *
from textfit import START, END, UNK, codes
from collections import defaultdict


def generate(key, seed):
    text = json.loads(Path("cache/text_" + key + ".json").read_text())
    rng = np.random.default_rng(seed)
    d = np.load("cache/omni.npz")
    y = d["y"]
    occurrence = defaultdict(list)
    for j, s in text:
        l = [START, START, *codes(s).tolist(), END, END]
        for k in range(len(s)):
            if s[k] in chidx:
                occurrence[l[k + 2]].append((j, k, l[k : k + 5]))
    for c in occurrence:
        rng.shuffle(occurrence[c])
    r = []
    ref = []
    who = []
    uses = defaultdict(int)
    for i, t in enumerate(y):
        seq = occurrence[t]
        if not seq:
            # Missing characters get no contextual information.
            j, k, x = -1, -1, [UNK, UNK, int(t), UNK, UNK]
        else:
            j, k, x = seq[uses[t] % len(seq)]
        ref.append([j, k])
        r.append(x)
        uses[t] += 1
        sel = []
        for u, c in enumerate(x):
            if u == 2:
                sel.append(i)
                continue
            if c in y:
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
    x = np.array(r)
    who = np.array(who)
    assert np.array_equal(x[:, 2], y)
    assert np.array_equal(who[:, 2], np.arange(len(y)))
    print(
        key,
        "distinct positions",
        len(set(map(tuple, ref))),
        "neighbors omni,printed,punct/edge",
        int(((who >= 0) & (who < 1820)).sum() - 1820),
        int((who >= 1820).sum()),
        int((who < 0).sum()),
    )
    np.savez("cache/windows_" + key + ".npz", text=x, who=who, ref=np.array(ref))


if __name__ == "__main__":
    generate("valid", 1001)
    generate("test", 1002)
