"""Document counts for one training fold. No reference text is exposed to the reader."""

import json
import math
import struct
import unicodedata
from collections import Counter
from pathlib import Path


def words(text):
    keys = set()
    for row in unicodedata.normalize("NFKC", text).splitlines():
        previous = 0
        for c in row:
            if c.isspace():
                continue
            if ord(c) >= 65536:
                previous = 0
                continue
            k = ord(c)
            keys.add(k)
            if previous:
                keys.add(previous * 65536 + k)
            previous = k
    return keys


def encode(counts):
    keys = sorted([x for x in counts if counts[x] >= 2], key=lambda k: (-counts[k], k))[
        :7800
    ]
    return b"".join(
        struct.pack("<IB", k, min(255, round(math.log1p(counts[k]) * 32))) for k in keys
    )


def tables(root, refs, fold, hold):
    path = root / f"counts{fold}"
    path.mkdir(exist_ok=True)
    groups = {}
    total = Counter()
    for k, row in enumerate(refs):
        if k in hold:
            continue
        c = words(row["text"])
        total.update(c)
        groups.setdefault(row["writer"], Counter()).update(c)
    (path / "test.bin").write_bytes(encode(total))
    for w, q in groups.items():
        if not str(w).isdecimal():
            raise ValueError("Unexpected writer ID")
        (path / f"{w}.bin").write_bytes(encode(total - q))


if __name__ == "__main__":
    d = Path("cache/jw/joint11")
    refs = json.loads((Path("benchmarks/jawildtext/ref.json")).read_text())
    for fold, hold in enumerate(json.loads((d / "folds.json").read_text())):
        tables(d, refs, fold, set(hold))
