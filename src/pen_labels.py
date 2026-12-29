"""Match line labels by IoU once. Model training filters by writer before accessing them."""

import json
import sys
from io import BytesIO
from pathlib import Path

import pyarrow.parquet as pq
from PIL import Image

root = Path(__file__).resolve().parents[1] / "benchmarks" / "jawildtext"
sys.path.insert(0, str(root))

from line_boxes import bounds, envelope, iou
from prepare import reference
from writer_folds import split

from score import normalize

d = Path("cache/jw/joint11")

refs = json.loads((root / "ref.json").read_text(encoding="utf8"))

parts = split(refs)
print([len(t) for t in parts])
assert sorted(idx for group in parts for idx in group) == list(range(1065))
assert parts == json.loads((root / "folds.json").read_text())
(d / "folds.json").write_text(json.dumps(parts))


def geometries():
    # Order before rescaling. The reference uses polygon centres, not
    # centres of their axis-aligned bounding boxes.
    k = 0
    for shard in (root / "shards.sha256").read_text().splitlines():
        f = pq.ParquetFile(root / shard.split()[1])
        for batch in f.iter_batches(batch_size=4, columns=["image", "polygons"]):
            for row in batch.to_pylist():
                v, gt = reference(row["polygons"])
                assert v == refs[k]["vertical"] and gt == refs[k]["text"]
                w, h = json.loads((root / f"images/{k}.shape").read_text())
                with Image.open(BytesIO(row["image"]["bytes"])) as image:
                    W, H = image.size
                ps = [
                    p["polygon"]
                    for p in row["polygons"]
                    if p.get("text") and p.get("polygon")
                ]

                def key(poly, v=v):
                    a, b = zip(*poly)
                    x = sum(a) / len(a)
                    y = sum(b) / len(b)
                    return (-x, y) if v else (y, x)

                yield (
                    v,
                    [
                        [[x * w / W, y * h / H] for x, y in p]
                        for p in sorted(ps, key=key)
                    ],
                )
                k += 1


regions = geometries()
links = []
for k, ref in enumerate(refs):
    page = json.loads((d / f"raster/{k}.json").read_text())
    gold = normalize(ref["text"]).split("\n")
    v, polys = next(regions)
    assert len(gold) == len(polys)
    truth = [bounds(t) for t in polys]
    items = []
    for i, r in enumerate(page["meta"]):
        pt = envelope(r["boxes"])
        overlap, j = max((iou(pt, q), a) for a, q in enumerate(truth))
        if overlap >= 0.52 and v == page["vertical"]:
            items.append((overlap, i, j))
    used = set()
    for score, i, j in sorted(items, reverse=True):
        if j not in used:
            links.append((k, i, gold[j], round(score, 5), v))
            used.add(j)
print(len(links), sum(len(r[2]) for r in links), sum(not r[4] for r in links))
for p in parts:
    a = [i for i in links if i[0] not in p]
    print(
        len(a),
        sum(len(r[2]) for r in a),
        sum(any("一" <= c <= "龠" for c in r[2]) for r in a),
    )
(d / "labels.json").write_text(json.dumps(links, ensure_ascii=False), encoding="utf8")
