"""Paired page comparisons; never let failed or slow pages disappear."""

import argparse
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path
from statistics import fmean

from diagnose import kind
from rapidfuzz.distance import Levenshtein
from writer_folds import split
from yomi_run import order

from score import BASE, assess, normalize, summarize


def compare(limit, csv_path=None):
    refs = json.loads((BASE / "ref.json").read_text(encoding="utf-8"))
    folds = json.loads((BASE / "folds.json").read_text())
    assert len(refs) == 1065 and split(refs) == folds
    names = ["ctc", "pen", "yomi"]
    hashes = {name: hashlib.sha256() for name in names}
    inputs = hashlib.sha256()
    ids = sorted(order()[:limit])
    detail = []
    fold_for = {k: i for i, g in enumerate(folds) for k in g}
    values = {}
    for k in ids:
        values[k] = {}
        data = (BASE / "images" / f"{k}.gray").read_bytes()
        shape = json.loads((BASE / "images" / f"{k}.shape").read_text())
        assert len(data) == shape[0] * shape[1]
        digest = hashlib.sha256(data).hexdigest()
        inputs.update(f"{k}\t{shape[0]}\t{shape[1]}\t{digest}\n".encode())
        truth = normalize(refs[k]["text"])
        detail.append(
            {
                "index": k,
                "fold": fold_for[k],
                "vertical": int(refs[k]["vertical"]),
                "length": len(truth),
            }
        )
        for name in names:
            pred = json.loads((BASE / name / f"{k}.json").read_text(encoding="utf-8"))
            if name == "yomi":
                assert digest == pred["input_sha256"]
            hashes[name].update(
                (json.dumps(pred["text"], ensure_ascii=False) + "\n").encode()
            )
            page = assess(pred, refs[k])
            ops = {"replace": 0, "delete": 0, "insert": 0, "han_errors": 0}
            for op, src, _ in Levenshtein.editops(truth, normalize(pred["text"])):
                ops[op] += 1
                if op != "insert" and kind(truth[src]) == "han":
                    ops["han_errors"] += 1
            assert ops["replace"] + ops["delete"] + ops["insert"] == page["edits"]
            values[k][name] = {**page, **ops}
            detail[-1][name + "_edits"] = page["edits"]
    if csv_path:
        with csv_path.open("w", encoding="utf-8", newline="") as out:
            writer = csv.DictWriter(
                out, fieldnames=list(detail[0]), lineterminator="\n"
            )
            writer.writeheader()
            writer.writerows(detail)

    def stats(pages):
        pairs = [values[k]["pen"]["score"] - values[k]["yomi"]["score"] for k in pages]
        return {
            **{name: summarize([values[k][name] for k in pages]) for name in names},
            "pen_minus_yomi": round(fmean(pairs), 8),
            "pen_better": sum(x > 0 for x in pairs),
            "tie": sum(x == 0 for x in pairs),
            "yomi_better": sum(x < 0 for x in pairs),
        }

    groups = {
        "all": ids,
        "horizontal": [k for k in ids if not refs[k]["vertical"]],
        "vertical": [k for k in ids if refs[k]["vertical"]],
    }
    by_writer = defaultdict(list)
    for k in ids:
        by_writer[refs[k]["writer"]].append(k)
    writers = [stats(ks) for ks in by_writer.values()]
    win = [q["pen_minus_yomi"] for q in writers]
    return {
        "images_sha256": inputs.hexdigest(),
        "text_sha256": {k: h.hexdigest() for k, h in hashes.items()},
        "groups": {g: stats(ks) for g, ks in groups.items() if ks},
        "writer_means": {
            "writers": len(win),
            **{
                name: round(fmean(q[name]["score"] for q in writers), 8)
                for name in names
            },
            "pen_better": sum(x > 0 for x in win),
            "tie": sum(x == 0 for x in win),
            "yomi_better": sum(x < 0 for x in win),
        },
        "folds": {
            f: stats(t)
            for f, fold in enumerate(folds)
            if (t := sorted(set(fold).intersection(ids)))
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=1065)
    parser.add_argument("--csv", type=Path)
    args = parser.parse_args()
    assert 1 <= args.limit <= 1065
    print(json.dumps(compare(args.limit, args.csv), indent=2))
