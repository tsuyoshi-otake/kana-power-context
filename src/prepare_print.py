import sys
from dataset import *


def make(source):
    x = np.load(source / "serif0.npy")[:6540]
    sets = [x]
    for name in ["ZenKurenaido", "HinaMincho"]:
        f = np.load(source / (name + ".npz"))
        xx = x.copy()
        xx[f["y"]] = f["x"]
        sets.append(xx)
    np.save("cache/train_print.npy", np.stack([np.stack(list(map(sample32, t))) for t in sets]))


if __name__ == "__main__":
    make(Path(sys.argv[1]))
