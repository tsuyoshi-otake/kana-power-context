from visual import *
import second


def create(tag):
    second.install()
    freeze("hi_" + tag)
    m, seed = restore("hi_" + tag)
    if tag == "5":
        x = np.load("cache/outside.npz")["small"]
    else:
        x = np.load("cache/omni.npz")["small"]
        if tag != "base":
            x = x[split() == int(tag)]
    v = module(m, x, 9)
    np.save("cache/hi_vec_" + tag + ".npy", v)
    print(tag, v.shape, flush=True)


if __name__ == "__main__":
    torch.set_num_threads(3)
    for tag in sys.argv[1:]:
        create(tag)
