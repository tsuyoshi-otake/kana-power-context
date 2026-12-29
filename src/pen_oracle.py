"""Diagnostic only: minimize edit distance over the line graphs from the excluded fold.

Freeze the row detector, including page order and newlines. Use known references
only here, never for choosing an actual OCR prediction. Postprocessing can change
a label, so this is a bound on these graphs, not on other recognition methods.
"""

import json
import struct
import sys
import zlib
from functools import lru_cache
from pathlib import Path

import numpy as np

from train_pen_paths import WORK, library

sys.path.insert(
    0, str(Path(__file__).resolve().parents[1] / "benchmarks" / "jawildtext")
)
from score import BASE, distance, normalize


@lru_cache(None)
def normalized(code):
    # The recognizer uses single BMP labels. Leave compound NFKC expansions
    # unchanged in this character-wise diagnostic.
    text = normalize(chr(code))
    if not text:
        return 0
    return ord(text) if len(text) == 1 and ord(text) < 65536 else code


def page(data, rows):
    arcs = []
    nodes = 1
    i = p = fallback = 0

    def fixed(text):
        nonlocal nodes
        for c in text:
            arcs.append(np.array([[nodes - 1, nodes, ord(c), 1]], dtype="<u2"))
            nodes += 1

    while p < len(data):
        w, n, size = struct.unpack_from("<III", data, p)
        p += 12
        if i:
            fixed("\n")
        if n:
            if not (1 < size and nodes + size <= 65535):
                raise ValueError("Page exceeds diagnostic graph capacity")
            length = (w + 8) * n
            a = np.frombuffer(data, np.int8, length, p).reshape(n, w + 8)
            segment = a[:, :8].copy().view("<u2")
            segment[:, 2] = [normalized(int(c)) for c in segment[:, 2]]
            segment[:, :2] += nodes - 1
            nodes += size - 1
            arcs.append(segment)
            p += length
        else:
            # No lattice in the fallback branch: hold its observed output fixed.
            fixed(rows[i])
            fallback += 1
        i += 1
    if p != len(data) or (i and i != len(rows)):
        raise ValueError("Inconsistent page layout")
    return (np.concatenate(arcs) if arcs else None), nodes, fallback


def minimum(lib, edges, nodes, ref):
    if edges is None:
        return len(ref)
    if not (
        np.all(edges[:, 0] < edges[:, 1])
        and np.all(edges[1:, 1] >= edges[:-1, 1])
        and nodes == int(edges[-1, 1]) + 1
        and nodes * (len(ref) + 1) < 10_000_000
    ):
        raise ValueError("Invalid page graph")
    target = np.array(list(map(ord, ref)), dtype=np.int32)
    gold = np.zeros(len(edges), dtype=np.float32)
    edits = lib.align_line(
        len(edges),
        nodes,
        edges.ctypes.data,
        len(ref),
        target.ctypes.data,
        gold.ctypes.data,
    )
    if edits < 0:
        raise ValueError("Disconnected page graph")
    return edits


def run():
    refs = json.loads((BASE / "ref.json").read_text(encoding="utf8"))
    folds = json.loads((WORK / "folds.json").read_text())
    assert folds == json.loads((BASE / "folds.json").read_text())
    lib = library()
    count = errors = actual = score = fixed = improvements = 0
    for f, ids in enumerate(folds):
        for k in ids:
            data = zlib.decompress((WORK / f"aug{f}/{k}.bin").read_bytes(), -15)
            out = normalize(
                json.loads((BASE / f"pen/{k}.json").read_text(encoding="utf8"))["text"]
            )
            ref = normalize(refs[k]["text"])
            e, n, bypass = page(data, out.split("\n"))
            best = minimum(lib, e, n, ref)
            real = distance(out, ref)
            errors += best
            actual += real
            score += max(0, 1 - best / len(ref))
            improvements += best > real
            count += 1
            fixed += bypass
    return {
        "pages": count,
        "actual_edits": actual,
        "min_edits": errors,
        "oracle_score": round(score / count, 8),
        "fixed_rows": fixed,
        "pages_beating_graph_after_context": improvements,
    }


if __name__ == "__main__":
    print(json.dumps(run(), indent=2))
