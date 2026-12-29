"""Write the five held-out Omniglot folds for the WebAssembly differential test."""

import json
from pathlib import Path

import numpy as np

from compact import eval_pair
from dataset import ROOT, obtain, omniglot, pack
from web_manifest import describe
from textfit import chars, START, END, UNK


def prepare():
    folder = Path("cache/packed")
    folder.mkdir(exist_ok=True, parents=True)
    if not Path("cache/omni.npz").exists():
        pack("omni", omniglot(obtain(ROOT, "images_background.zip")))
    with np.load("cache/omni.npz") as inp:
        assert inp["x"].shape == (1820, 64, 64)
        assert inp["small"].shape == (1820, 32, 32)
        assert inp["x"].dtype == inp["small"].dtype == np.uint8
        for key in ("x", "small"):
            inp[key].tofile(folder / key)
        (folder / "labels.json").write_text(json.dumps(inp["y"].tolist()))

    # Supply only the four known symbols on each side, never the target.
    def as_text(ids):
        return "".join(
            "\ufffd" if i == UNK else chars[i] for i in ids if i not in (START, END)
        )

    with np.load("data/long_test.npz") as windows:
        context = [[as_text(row[:4]), as_text(row[5:])] for row in windows["text"]]
    (folder / "context.json").write_text(json.dumps(context))

    manifest = {}
    for k in range(5):
        src = eval_pair(f"fold{k}")
        for name in (f"fold{k}", f"hi_{k}"):
            manifest[name] = describe(name, src)
    (folder / "folds.json").write_text(json.dumps(manifest))


if __name__ == "__main__":
    prepare()
