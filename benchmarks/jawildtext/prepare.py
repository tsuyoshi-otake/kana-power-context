"""Prepare evaluation-only page arrays and isolate page transcription references."""

import json
import random
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

import pyarrow.parquet as pq
from download import matches
from PIL import Image

D = Path(__file__).resolve().parent


def reference(polys):
    keep = [q for q in polys if q.get("text") and q.get("polygon")]
    info = []
    for q in keep:
        a, b = zip(*q["polygon"])
        info.append(
            (
                sum(a) / len(a),
                sum(b) / len(b),
                max(b) - min(b) > max(a) - min(a),
                q["text"],
            )
        )
    vertical = sum(a[2] for a in info) > len(info) / 2
    order = sorted(info, key=lambda a: (-a[0], a[1]) if vertical else (a[1], a[0]))
    return vertical, "\n".join(a[3] for a in order)


def convert(pair):
    pos, row = pair
    stem = D / "images" / str(pos)
    if (
        not stem.with_suffix(".gray").exists()
        or not stem.with_suffix(".shape").exists()
    ):
        img = Image.open(BytesIO(row["image"]["bytes"])).convert("L")
        f = min(1, 1600 / max(img.size))
        img = img.resize(
            tuple(round(x * f) for x in img.size), Image.Resampling.LANCZOS
        )
        stem.with_suffix(".shape").write_text(json.dumps(img.size))
        stem.with_suffix(".gray").write_bytes(img.tobytes())
    return pos


def main():
    (D / "images").mkdir(exist_ok=True)
    paths = []
    for item in (D / "shards.sha256").read_text(encoding="utf-8").splitlines():
        digest, name = item.split()
        path = D / name
        if not matches(path, digest):
            raise ValueError(f"Wrong digest for {name}")
        paths.append(path)
    assert len(paths) == 6
    refs = []
    dev = None
    for path in paths:
        md = pq.read_table(path, columns=["polygons", "writer_id", "tool"]).to_pylist()
        if dev is None:
            rng = random.Random(20261229)
            dev = []
            for direction in ["horizontal", "vertical"]:
                for tool in sorted(set(x["tool"] for x in md)):
                    group = [
                        k
                        for k, x in enumerate(md)
                        if x["tool"] == tool
                        and all(t["direction"] == direction for t in x["polygons"])
                    ]
                    dev.extend(rng.sample(group, 4))
            (D / "subset.json").write_text(json.dumps(dev))
        for item in md:
            v, text = reference(item["polygons"])
            refs.append(
                dict(
                    vertical=v, text=text, writer=item["writer_id"], medium=item["tool"]
                )
            )
    print(
        "pages",
        len(refs),
        "vertical",
        sum(x["vertical"] for x in refs),
        "dev",
        len(dev),
        "writers",
        len(set(x["writer"] for x in refs)),
        flush=True,
    )
    assert (
        len(refs) == 1065
        and sum(x["vertical"] for x in refs) == 293
        and len(dev) == len(set(dev)) == 32
    )
    (D / "ref.json").write_text(json.dumps(refs, ensure_ascii=False), encoding="utf-8")
    pos = 0
    with ThreadPoolExecutor(3) as pool:
        for path in paths:
            for batch in pq.ParquetFile(path).iter_batches(
                batch_size=8, columns=["image"]
            ):
                result = list(pool.map(convert, enumerate(batch.to_pylist(), pos)))
                pos += len(result)
            print(pos, "pages ready", flush=True)


if __name__ == "__main__":
    main()
