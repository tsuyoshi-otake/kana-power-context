"""Independent calibration fonts. Labels are taken from the v4 vocabulary."""

from samples import noto
import numpy as np
from pathlib import Path
from PIL import Image, ImageDraw
from check_tomoe import preprocess
import hashlib, json, sys


def calibrate(path):
    alphabet = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text("utf-8"))
    info = {}
    for j, weight in enumerate(["Regular", "Bold"]):
        ttc = path / ("NotoSerifCJK-" + weight + ".ttc")
        imgs = [img for _, _, img in noto(ttc, alphabet)]
        im = Image.new("L", (160, 160), 255)
        rng = np.random.default_rng(2343 + j)
        ImageDraw.Draw(im).line([tuple(t) for t in rng.integers(8, 152, (18, 2))], fill=0, width=5)
        imgs.append(preprocess(im))
        np.save("cache/serif" + str(j) + ".npy", np.stack(imgs))
        info[ttc.name] = hashlib.sha256(ttc.read_bytes()).hexdigest()
    Path("results/serif_sha256.json").write_text(json.dumps(info, indent=2) + "\n")


if __name__ == "__main__":
    calibrate(Path(sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/opentype/noto"))
