from pathlib import Path
import zipfile, numpy as np, json, io, hashlib, sys, os
from PIL import Image, ImageOps
from check_tomoe import obtain, preprocess, omniglot, SOURCES

ROOT = Path("data")
SOURCE = Path("cache")
labels = json.loads((ROOT / "KanjiDNN_v4_classes.json").read_text("utf-8"))
hira = (
    "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん"
)
kata = "".join(chr(ord(s) + 96) for s in hira)
chars = hira + kata
ids = np.array([labels.index(c) for c in chars])
chidx = {s: i for i, s in enumerate(chars)}
SOURCES.update(
    {
        "inoue.zip": (
            "https://codeload.github.com/inoueMashuu/hiragana-dataset/zip/refs/heads/master",
            "c4f5ce1a13715e442c40970e52eb09c806eb1ba2d8cf619d75f68be067b8d1fd",
        ),
        "fonts.zip": (
            "https://raw.githubusercontent.com/Orzelius/7500-unique-kana-images/master/images.zip",
            "2de5187da138a6c705a1afb13482a90c85553792bbacbc4358369bfb4b5d6b31",
        ),
    }
)


def sample32(a):
    im = Image.fromarray(a)
    return np.array(im.resize((32, 32), Image.Resampling.LANCZOS))


def pack(tag, rows):
    paths, cs, xx = zip(*rows)
    y = np.array([labels.index(c) for c in cs])
    x = np.stack(xx)
    small = np.stack(list(map(sample32, x)))
    assert x.shape[1:] == (64, 64) and np.all(x.max((1, 2)) > 0)
    np.savez(SOURCE / (tag + ".npz"), x=x, y=y, ids=paths, small=small)
    print(tag, len(x), len(np.unique(y)), len(set(t.tobytes() for t in x)), flush=True)


def test():
    pack("omni", omniglot(obtain(ROOT, "images_background.zip")))
    z = zipfile.ZipFile(obtain(ROOT, "inoue.zip"))
    letters = "A I U E O KA KI KU KE KO SA SHI SU SE SO TA CHI TSU TE TO NA NI NU NE NO HA HI FU HE HO MA MI MU ME MO YA YU YO RA RI RU RE RO WA WO N DA JI BA PI".split()

    def read(p):
        a = Image.open(io.BytesIO(z.read(p))).convert("L")
        return preprocess(ImageOps.invert(a))

    pack(
        "outside",
        (
            (n, c, read(n))
            for s, c in zip(letters, hira + "だじばぴ", strict=True)
            for k in range(20)
            for n in [f"hiragana-dataset-master/hiragana_images/kana{s}{k}.jpg"]
        ),
    )


def fonts():
    stems = (
        [s + v for s in "kstnhm" for v in "aiueo"]
        + ["ya", "yu", "yo"]
        + ["r" + v for v in "aiueo"]
        + ["wa", "wo"]
    )
    with zipfile.ZipFile(obtain(ROOT, "fonts.zip")) as z:

        def rows():
            for script, abc in [("hiragana", hira), ("katakana", kata)]:
                for s, c in zip(stems, abc[5:-1], strict=True):
                    for n in sorted(z.namelist()):
                        if n.startswith(script + "/" + s + "_") and n.endswith("dakufalse.jpeg"):
                            im = Image.open(io.BytesIO(z.read(n))).convert("L")
                            if np.array(im).max() < 90:
                                continue
                            yield n, c, preprocess(ImageOps.invert(im))

        pack("fonts", rows())


def extra():
    import pyarrow.parquet as pq

    digests = "f71da3a72e2072febc7f93829608f377f9c13a7147b90cf4191f80566ae047d8 46f63a6e8a3aec77a0d28b2a14554c55e2f562f30adfb12324c7c8ca38981aaf 1ae9738e6546c22a001f33cc6ce00f21c11567548fb92b1b9c3ae66b1ab37d83 c979ecba742eba630e545f2552ce718d03f2f6c7fadbd4584b1aadfab11e2a00 b7d977132b4637b532fcebf1761e71110737572b6235714fa4a0e4cc190b832c b2a0fe5352c61c5a33db437f11198b3febe2f5df3fe74f11b669881c01703ad9".split()

    def rows():
        for i, digest in enumerate(digests):
            name = f"train-{i:05}-of-00006.parquet"
            SOURCES[name] = (
                "https://huggingface.co/datasets/JustANormalTinkerer/real-handwritten-kana/resolve/main/data/"
                + name,
                digest,
            )
            source = obtain(SOURCE, name)
            table = pq.read_table(source, columns=["image", "glyph_id", "label", "confidence"])
            for d in table.to_pylist():
                if d["label"] not in chidx or d["confidence"] < 0.76:
                    continue
                im = Image.open(io.BytesIO(d["image"]["bytes"])).getchannel("A")
                if im.getextrema()[1] < 90:
                    continue
                yield d["glyph_id"], d["label"], preprocess(ImageOps.invert(im))

    pack("extra", rows())


def dedup():
    seen = set()
    for name in ["omni", "outside", "fonts", "extra"]:
        f = np.load(f"cache/{name}.npz")
        keep = []
        for x in f["small"]:
            key = x.tobytes()
            keep.append(key not in seen)
            seen.add(key)
        print("Excluded training", name, len(keep) - sum(keep))
        if name in ["extra", "fonts"]:
            np.save("cache/" + name + "_keep.npy", np.array(keep))


if __name__ == "__main__":
    SOURCE.mkdir(exist_ok=True)
    for arg in sys.argv[1:] or ["test", "fonts", "extra", "dedup"]:
        globals()[arg]()
