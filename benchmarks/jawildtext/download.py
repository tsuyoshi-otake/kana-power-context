"""Download and verify the six public handwriting_ocr shards."""

import argparse
import hashlib
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

D = Path(__file__).resolve().parent
VERSION = "627ca7ea7c224ffe1accff8737991fc2240784fa"
BASE = "https://huggingface.co/datasets/llm-jp/jawildtext/resolve"


def matches(path, digest):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == digest


def obtain(row):
    digest, name = row.split()
    target = D / name
    if target.is_file():
        if not matches(target, digest):
            raise ValueError(
                f"Unexpected digest of {name}. Check the existing file before replacing it."
            )
        print(name, "verified")
        return
    partial = D / (name + ".part")
    for attempt, revision in enumerate((VERSION, VERSION, "main", VERSION)):
        try:
            with (
                urlopen(
                    f"{BASE}/{revision}/handwriting_ocr/{name}", timeout=120
                ) as response,
                partial.open("wb") as out,
            ):
                while block := response.read(1048576):
                    out.write(block)
            if not matches(partial, digest):
                raise ValueError("Unexpected dataset content")
            partial.replace(target)
            print(name, "ready", flush=True)
            return
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2**attempt)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--workers", type=int, default=2)
    args = p.parse_args()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        list(
            pool.map(
                obtain, (D / "shards.sha256").read_text(encoding="utf-8").splitlines()
            )
        )
