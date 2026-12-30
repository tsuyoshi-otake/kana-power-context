"""Recompute the release table from paired JaWildText edit counts, without OCR."""

import csv
import json
from math import fsum
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load(path):
    with path.open(encoding="utf-8", newline="") as stream:
        return [{k: int(v) for k, v in r.items()} for r in csv.DictReader(stream)]


def checked_pages():
    folds = json.loads((HERE.parent / "folds.json").read_text(encoding="utf-8"))
    pages = load(HERE / "paired.csv")
    control = load(HERE.parent / "paired.csv")
    if len(folds) != 5 or sorted(sum(folds, [])) != list(range(1065)):
        raise ValueError("Invalid fold assignment")
    if len(pages) != len(control) or len(pages) != 1065:
        raise ValueError("Missing or extra pages")
    for i, (row, ref) in enumerate(zip(pages, control)):
        if row["index"] != i or not 0 <= row["fold"] < 5 or i not in folds[row["fold"]]:
            raise ValueError(f"Invalid page or fold at {i}")
        if any(row[k] != ref[k] for k in ("index", "fold", "vertical", "length", "yomi_edits")):
            raise ValueError(f"Control mismatch at {i}")
        if min(row.values()) < 0 or row["length"] == 0 or row["vertical"] > 1:
            raise ValueError(f"Invalid counts at {i}")
    return pages


def table_line(label, pages):
    length = sum(p["length"] for p in pages)
    cells = [label, f"{len(pages):,}", f"{length:,}"]
    for key in ("recheck_edits", "yomi_edits"):
        errors = sum(p[key] for p in pages)
        score = fsum(max(0, 1 - p[key] / p["length"]) for p in pages) / len(pages)
        cells.extend((f"{errors:,}", f"{errors/length:.2%}", f"{score:.2%}"))
    return "| " + " | ".join(cells) + " |"


def main():
    pages = checked_pages()
    groups = {
        "全5組": pages,
        "組0（配布モデル）": [p for p in pages if p["fold"] == 0],
        "組1〜4": [p for p in pages if p["fold"] != 0],
        "横書き": [p for p in pages if not p["vertical"]],
        "縦書き": [p for p in pages if p["vertical"]],
    }
    report = (HERE / "README.md").read_text(encoding="utf-8").splitlines()
    for label, group in groups.items():
        line = table_line(label, group)
        print(line)
        if report.count(line) != 1:
            raise ValueError(f"README mismatch for {label}")


if __name__ == "__main__":
    main()
