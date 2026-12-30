"""Recompute cohort totals and paired comparisons without images or model files."""

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
COUNTS = ("length", "replace", "delete", "insert", "edits", "exact", "blank")


def check(value, expected, label):
    if value != expected:
        raise ValueError(f"{label}: {value!r} != {expected!r}")


def verify(folder, pages, chars, engines):
    summary = json.loads((folder / "summary.json").read_text(encoding="utf-8"))
    inputs = {}
    by_engine = {name: {} for name in engines}
    with (folder / "paired.csv").open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            key, page = row["engine"], int(row["id"])
            if page in by_engine[key]:
                raise ValueError(f"Repeated page {key}/{page}")
            pair = row["input_sha256"], int(row["length"]), row.get("kind")
            check(pair, inputs.setdefault(page, pair), f"{key}/{page} input")
            counts = {k: int(row[k]) for k in COUNTS}
            if min(counts.values()) < 0 or not counts["length"]:
                raise ValueError(f"Invalid counts {key}/{page}")
            edits = sum(counts[k] for k in ("replace", "delete", "insert"))
            check(counts["edits"], edits, f"{key}/{page} edits")
            check(counts["exact"], int(edits == 0), f"{key}/{page} exact")
            by_engine[key][page] = counts

    check(len({r[0] for r in inputs.values()}), pages, "unique input images")
    check(sum(r[1] for r in inputs.values()), chars, "characters")
    check(set(summary["metrics"]), set(engines), "engines")
    check(set(summary.get("subsets", {})), {v[2] for v in inputs.values()} - {None}, "groups")
    for name, rows in by_engine.items():
        check(set(rows), set(range(1, pages + 1)), name)
    for group, data in [(None, summary), *summary.get("subsets", {}).items()]:
        ids = [i for i, x in inputs.items() if group is None or x[2] == group]
        for name, rows in by_engine.items():
            totals = {k: sum(rows[i][k] for i in ids) for k in COUNTS}
            cer = totals["edits"] / totals["length"]
            for k, value in dict(totals, pages=len(ids), cer=cer).items():
                check(value, data["metrics"][name][k], f"{name}/{group}/{k}")
            if group is None:
                print(folder.name, name, f"{totals['edits']}/{chars}", f"{cer:.2%}")
        for label, pair in data["paired"].items():
            a, b = label.split("_vs_")
            diff = [by_engine[b][i]["edits"] - by_engine[a][i]["edits"] for i in ids]
            for key, value in (("fewer_edits", sum(diff)), ("wins", sum(d > 0 for d in diff)),
                               ("ties", diff.count(0)), ("losses", sum(d < 0 for d in diff))):
                check(value, pair[key], f"{group}/{label}/{key}")
            if group is None and b == "recheck":
                print("  Recheck vs", a, "W/L/D", pair["losses"], pair["wins"], pair["ties"])


if __name__ == "__main__":
    verify(ROOT / "letters16", 16, 2767, ("recheck", "power", "encoder", "multiscale", "yomi"))
    verify(ROOT / "memo57", 57, 1995, ("recheck", "power", "yomi"))
