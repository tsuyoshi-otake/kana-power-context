"""Recompute evaluation with the new geometry, including rows dropped or recovered."""

import json
from collections import defaultdict
from statistics import fmean

import diagnose
import line_boxes
import positions

import score


def writer_comparison():
    """Give every writer the same weight, regardless of page count."""
    groups = defaultdict(list)
    refs = json.loads((score.BASE / "ref.json").read_text(encoding="utf-8"))
    for i, ref in enumerate(refs):
        values = []
        for folder in ("refined", "ctc"):
            path = score.BASE / folder / f"{i}.json"
            pred = json.loads(path.read_text(encoding="utf-8"))
            values.append(score.assess(pred, ref)["score"])
        groups[ref["writer"]].append(values)
    scores = [
        (fmean(x[0] for x in pairs), fmean(x[1] for x in pairs))
        for pairs in groups.values()
    ]
    return {
        "writers": len(scores),
        "better": sum(a < b for a, b in scores),
        "same": sum(a == b for a, b in scores),
        "worse": sum(a > b for a, b in scores),
        "refined": round(fmean(a for a, _ in scores), 8),
        "ctc": round(fmean(b for _, b in scores), 8),
    }


def report():
    return {
        "scores": score.evaluate("ctc"),
        "diagnostics": diagnose.run("refined", "ctc"),
        "by_writer": writer_comparison(),
        "positions": positions.measure("ctc"),
        "line_regions": line_boxes.evaluate(list(line_boxes.references()), "ctc-boxes"),
    }


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
