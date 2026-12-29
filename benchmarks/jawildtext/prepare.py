"""Prepare shared page arrays and keep scoring labels separate from the images."""

import argparse
import json
import random
from concurrent.futures import ThreadPoolExecutor
from functools import partial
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


def convert(pair, *, verify=False):
    pos, row = pair
    stem = D / "images" / str(pos)
    if (
        verify
        or not stem.with_suffix(".gray").exists()
        or not stem.with_suffix(".shape").exists()
    ):
        img = Image.open(BytesIO(row["image"]["bytes"])).convert("L")
        f = min(1, 1600 / max(img.size))
        img = img.resize(
            tuple(round(x * f) for x in img.size), Image.Resampling.LANCZOS
        )
        if verify:
            if (
                tuple(json.loads(stem.with_suffix(".shape").read_text())) != img.size
                or stem.with_suffix(".gray").read_bytes() != img.tobytes()
            ):
                raise ValueError(f"Stale or inconsistent page {pos}")
            return pos
        stem.with_suffix(".shape").write_text(json.dumps(img.size))
        stem.with_suffix(".gray").write_bytes(img.tobytes())
    return pos


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--verify",
        action="store_true",
        help="Recompute every page and compare it without writing files",
    )
    args = parser.parse_args()

    def save_or_check(name, obj):
        path = D / name
        if args.verify:
            if json.loads(path.read_text(encoding="utf-8")) != obj:
                raise ValueError(f"Wrong {name}")
        else:
            path.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")

    if not args.verify:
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
            save_or_check("subset.json", dev)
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
    save_or_check("ref.json", refs)
    pos = 0
    with ThreadPoolExecutor(1 if args.verify else 3) as pool:
        prepare = partial(convert, verify=args.verify)
        for path in paths:
            for batch in pq.ParquetFile(path).iter_batches(
                batch_size=8, columns=["image"]
            ):
                result = list(pool.map(prepare, enumerate(batch.to_pylist(), pos)))
                pos += len(result)
            print(pos, "pages verified" if args.verify else "pages ready", flush=True)
    if pos != len(refs):
        raise ValueError("Missing input pages")


if __name__ == "__main__":
    main()
