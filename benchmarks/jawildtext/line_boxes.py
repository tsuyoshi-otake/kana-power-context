"""Geometric page diagnostics; only line regions are annotated. Never used at inference."""
import json
from io import BytesIO

import pyarrow.parquet as pq
from PIL import Image

from score import BASE


def bounds(points):
    xs, ys = zip(*points)
    return min(xs), min(ys), max(xs), max(ys)


def envelope(line):
    return bounds(
        p
        for c in line
        for p in [(c["x"], c["y"]), (c["x"] + c["width"], c["y"] + c["height"])]
    )


def iou(a, b):
    def area(r):
        return max(0, r[2] - r[0]) * max(0, r[3] - r[1])

    overlap = area((max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])))
    return overlap / (area(a) + area(b) - overlap) if overlap else 0.0


def matches(predictions, targets, threshold):
    # Maximum cardinality. Neither reading order nor recognition scores break ties.
    edges = [[i for i, t in enumerate(targets) if iou(p, t) >= threshold] for p in predictions]
    owner = {}

    def assign(j, seen):
        for i in edges[j]:
            if i in seen:
                continue
            seen.add(i)
            if i not in owner or assign(owner[i], seen):
                owner[i] = j
                return True
        return False

    return sum(assign(j, set()) for j in range(len(predictions)))


def horizontal_center(points):
    x, y = zip(*points)
    return sum(y) / len(y), sum(x) / len(x)


def references(horizontal_order=False):
    index = 0
    for line in (BASE / "shards.sha256").read_text().splitlines():
        source = pq.ParquetFile(BASE / line.split()[1])
        for batch in source.iter_batches(batch_size=4, columns=["polygons", "image"]):
            for item in batch.to_pylist():
                with Image.open(BytesIO(item["image"]["bytes"])) as image:
                    w, h = image.size
                u, v = json.loads((BASE / "images" / f"{index}.shape").read_text())
                polygons = [
                    q["polygon"]
                    for q in item["polygons"] if q.get("text") and q.get("polygon")
                ]
                if horizontal_order:
                    # Same centre order as prepare.reference for horizontal pages.
                    polygons.sort(key=horizontal_center)
                yield [
                    bounds((x * u / w, y * v / h) for x, y in polygon)
                    for polygon in polygons
                ]
                index += 1
    assert index == 1065


def evaluate(refs, folder):
    expected, total = sum(map(len, refs)), 0
    counts = {0.5: 0, 0.75: 0}
    for i, ref in enumerate(refs):
        boxes = json.loads((BASE / folder / f"{i}.json").read_text())
        pred = [envelope(row) for row in boxes if row]
        total += len(pred)
        for threshold in counts:
            counts[threshold] += matches(pred, ref, threshold)
    return {
        "reference_lines": expected, "predicted_lines": total,
        "overlap": {
            threshold: {
                "matches": n,
                "precision": round(n / total, 8) if total else 0,
                "recall": round(n / expected, 8),
                "f1": round(2 * n / (expected + total), 8),
            }
            for threshold, n in counts.items()
        },
    }


if __name__ == "__main__":
    refs = list(references())
    print(json.dumps({key: evaluate(refs, key) for key in ("boxes-v0.7", "boxes")}, indent=2))
