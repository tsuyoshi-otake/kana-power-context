"""Prepare five independent fonts. Reserve Klee One and BIZ UDGothic for evaluation."""

from pathlib import Path
from compare import yomogi
from check_tomoe import SOURCES, obtain, logits
from cache_net import split, make_session
from power import load_model
import numpy as np
import json, sys

FONTS = {
    "KleeOne": "bf4063f030cc2ae6adf0a11424a1888e5c0eb4438f1f6d02f52294af868e9b3a",
    "BIZUDGothic": "709fcd41e3209fb765da750472f55ccdf925653e9fa7e1eb007cb65c8f749c75",
    "ZenKurenaido": "58b8d930d9fc10c8a5810c085bae378dacb98d0779073ee6d53d919f19ee6a4f",
    "HinaMincho": "8395fafa0c2721b4b5c274031e1336fea0f703d908b175ee21f8ba2f1ad566a0",
    "ZenMaruGothic": "a0c0b53543e0993ae2225e629c833f3d51495ad31720694ff112ce4ce11111ef",
}


def render(key):
    t = key + "-Regular.ttf"
    SOURCES[t] = (
        f"https://raw.githubusercontent.com/google/fonts/main/ofl/{key.lower()}/{t}",
        FONTS[key],
    )
    font = obtain(Path("cache"), t)
    data = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text("utf8"))
    ids, _, imgs = zip(*yomogi(font, data))
    np.savez("cache/" + key + ".npz", x=np.stack(imgs), y=np.array(ids))


def extract(body):
    session = make_session(split(load_model("models/" + body + ".npz")), 6)
    for key in FONTS:
        if not Path("cache/" + key + ".npz").is_file():
            render(key)
        f = np.load("cache/" + key + ".npz")
        x = logits(session, f["x"])
        print(body, key, len(x), flush=True)
        np.save(f"cache/{body}_{key}.npy", x)


if __name__ == "__main__":
    if sys.argv[1] == "render":
        for key in sys.argv[2:]:
            render(key)
    else:
        for b in sys.argv[1:]:
            extract(b)
