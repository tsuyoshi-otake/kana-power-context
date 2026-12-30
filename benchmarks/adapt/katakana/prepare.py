"""Prepare the external katakana inputs. Run from the repository root with PYTHONPATH=src."""

import argparse
import io
import json
import re
import tarfile
import zipfile
from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from PIL import Image, ImageOps

from check_tomoe import preprocess
from dataset import labels, sample32

LEF = "https://codeload.github.com/LefebvreTom/CNN_Katagana_Recognition/zip/f30d16d431af6756164220c94ae77e98f21e80b6"
KAT = "https://codeload.github.com/lnastaly/katakana-recognition/tar.gz/bb87cf63a703ce4d6959b2eda3727057ba5ace71"
KANA = {}
for roman, kana in (
    ("a i u e o", "アイウエオ"),
    ("ka ki ku ke ko", "カキクケコ"),
    ("sa shi su se so", "サシスセソ"),
    ("ta chi tsu te to", "タチツテト"),
    ("na ni nu ne no", "ナニヌネノ"),
    ("ha hi fu he ho", "ハヒフヘホ"),
    ("ma mi mu me mo", "マミムメモ"),
    ("ya yu yo", "ヤユヨ"),
    ("ra ri ru re ro", "ラリルレロ"),
    ("wa wi we wo n", "ワヰヱヲン"),
):
    KANA.update(zip(roman.split(), kana, strict=True))

# Digest of the concatenated .x, .small, .json files in that order.
INPUTS = {
    "lef": "3cce3799ad98a78f0e41c39afa83b6cd8338ae1fa314409de6321ea447ddc714",
    "kat144": "3f584bfb1c981d15350efab7b0e2d9d8256d1dfa4461fd70f0ef56381d7b36e8",
}


def lefebvre():
    """Only the author's 48 personal test drawings, white ink on black."""
    with urlopen(LEF, timeout=60) as response:
        raw = response.read(500_000)
    if (
        sha256(raw).hexdigest()
        != "186fa723e32e720dea0696f02bdd0ba2adc11a8859b620e2817e7da56e83c697"
    ):
        raise ValueError("Unexpected LefebvreTom archive")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        paths = {
            Path(path).name: path
            for path in archive.namelist()
            if path.endswith(".png")
        }
        for name, char in KANA.items():
            path = paths[f"testDetection{name.upper()}.png"]
            with archive.open(path) as handle, Image.open(handle) as image:
                yield (
                    labels.index(char),
                    preprocess(ImageOps.invert(image.convert("L"))),
                )


def katakana_images():
    """Read only the 150 classification images, stopping before the model files."""
    pattern = re.compile(
        r"(?:train|validation)/([a-z]+)/[0-9a-f]{8}-\1(\d+)\.(?:jpg|png)"
    )
    files = {}
    with (
        urlopen(KAT, timeout=60) as response,
        tarfile.open(fileobj=response, mode="r|gz") as archive,
    ):
        for member in archive:
            if member.offset > 8_000_000:
                raise ValueError("Unexpected lnastaly archive layout")
            path = member.name.partition("/datasets/dataset_mnv2/")[2]
            match = pattern.fullmatch(path)
            if not match or not member.isfile():
                continue
            if member.size > 100_000:
                raise ValueError(f"Unexpected image size for {path}")
            with archive.extractfile(member) as handle:
                files[path] = handle.read()
            if len(files) == 150:
                break

    digest = sha256()
    images = {}
    for path, raw in sorted(files.items()):
        digest.update(path.encode("ascii"))
        digest.update(sha256(raw).digest())
        name, index = pattern.fullmatch(path).groups()
        images[name, int(index)] = raw
    if (
        digest.hexdigest()
        != "8286c13ce7edfc42c9bc5065aebd781f16bb28f97d5682b51090f003a4ac9f3f"
    ):
        raise ValueError("Unexpected lnastaly images")
    return images


def katakana():
    """Keep the first example of each near-identical shape within its class."""
    images = katakana_images()
    for name in ("a", "n", "no", "nu", "shi", "so", "su", "ta", "tsu", "ya"):
        kept = []
        for index in range(1, 16):
            with Image.open(io.BytesIO(images[name, index])) as image:
                pixels = preprocess(image)
            vector = pixels.ravel().astype(np.float64)
            vector /= np.linalg.norm(vector)
            if any(vector @ other >= 0.995 for other in kept):
                continue
            kept.append(vector)
            yield labels.index(KANA[name]), pixels


def prepare(name, rows):
    truth, pixels = zip(*rows, strict=True)
    files = {
        name + ".x": np.stack(pixels).tobytes(),
        name + ".small": np.stack([sample32(x) for x in pixels]).tobytes(),
        name + ".json": json.dumps(truth).encode(),
    }
    if sha256(b"".join(files.values())).hexdigest() != INPUTS[name]:
        raise ValueError(
            f"{name} inputs changed. Check preprocessing and requirements.txt."
        )
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("cache/adapt"))
    args = parser.parse_args()
    files = prepare("lef", lefebvre()) | prepare("kat144", katakana())
    args.out.mkdir(parents=True, exist_ok=True)
    for name, payload in files.items():
        target = args.out / name
        if target.is_symlink():
            if target.read_bytes() != payload:
                raise ValueError(
                    f"Refusing to overwrite a different input through {target}"
                )
        else:
            target.write_bytes(payload)
        print(target, len(payload))


if __name__ == "__main__":
    main()
