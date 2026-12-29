"""Local YomiToku control. No reference files, page IDs as input paths only."""

import argparse
import hashlib
import json
import random
import time
from importlib.metadata import version
from pathlib import Path

BASE = Path(__file__).resolve().parent
PINS = {
    "yomitoku-text-detector-dbnet-v2_1": (
        "3ac8375d1fd124e8074b013a32f2085d1199654c",
        "fa090966e7f7c1783a10d8543d150405487906ef3aabcb07db7bc57b39a1e7c5",
    ),
    "yomitoku-text-recognizer-parseq-middle-dynw-v5": (
        "cfe941a992ba3eedbdd3d54ef22ef34d39a88fa7",
        "f3358d54b55731d732609b9806e1577f02e82be519b357c4ddbc6d7e6e280c1a",
    ),
}


def ordered(words):
    """Match the dataset's geometric reading order using only predicted polygons."""
    rows = []
    for word in words:
        if not word.content or not word.points:
            continue
        x, y = zip(*word.points)
        rows.append(
            (
                sum(x) / len(x),
                sum(y) / len(y),
                max(y) - min(y) > max(x) - min(x),
                word.content,
            )
        )
    vertical = sum(q[2] for q in rows) > len(rows) / 2
    rows.sort(key=lambda q: (-q[0], q[1]) if vertical else (q[1], q[0]))
    return {"text": "\n".join(q[3] for q in rows), "vertical": vertical}


def open_ocr(threads):
    import cv2
    import torch
    from huggingface_hub import hf_hub_download
    from yomitoku import OCR

    assert version("yomitoku") == "0.16.2"
    cv2.setNumThreads(1)
    torch.set_num_threads(threads)
    torch.set_num_interop_threads(1)
    for name, (revision, expected) in PINS.items():
        asset = Path(hf_hub_download("KotaroKinoshita/" + name, "model.safetensors"))
        with asset.open("rb") as handle:
            digest = hashlib.file_digest(handle, "sha256").hexdigest()
        if asset.parent.name != revision or digest != expected:
            raise ValueError(f"Unexpected weights for {name}: expected {revision}")
    return OCR(device="cpu", visualize=False)


def order():
    ids = list(range(1065))
    random.Random(20261229).shuffle(ids)
    return ids


def main():
    import numpy as np

    parser = argparse.ArgumentParser()
    parser.add_argument("--worker", type=int, default=0)
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--limit", type=int, default=1065)
    args = parser.parse_args()
    assert 0 <= args.worker < args.workers and 0 < args.limit <= 1065
    dest = BASE / "yomi"
    dest.mkdir(exist_ok=True)
    ocr = open_ocr(args.threads)
    for i, k in enumerate(order()[: args.limit]):
        if i % args.workers != args.worker:
            continue
        out = dest / f"{k}.json"
        if out.exists():
            continue
        w, h = json.loads((BASE / "images" / f"{k}.shape").read_text())
        gray = (BASE / "images" / f"{k}.gray").read_bytes()
        bgr = np.frombuffer(gray, dtype=np.uint8).reshape(h, w, 1).repeat(3, axis=2)
        start = time.perf_counter()
        result, _ = ocr(bgr)
        record = ordered(result.words)
        record["input_sha256"] = hashlib.sha256(gray).hexdigest()
        out.with_suffix(".tmp").write_text(
            json.dumps(record, ensure_ascii=False), encoding="utf-8"
        )
        out.with_suffix(".tmp").replace(out)
        print(
            i, k, len(result.words), round(time.perf_counter() - start, 3), flush=True
        )


if __name__ == "__main__":
    main()
