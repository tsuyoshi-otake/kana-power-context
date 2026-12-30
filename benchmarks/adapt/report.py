"""Pair predictions by image and label. No aggregate combines the corpora."""

import csv
import json
from pathlib import Path

import numpy as np

ROOT = Path("cache/adapt")
LABELS = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text())
SIZES = {
    "omni": 1820,
    "outside": 1000,
    "fresh": 920,
    "extra": 3680,
    "tomoe": 3035,
    "printed": 584,
    "dev": 1200,
    "test": 4459,
    "lef": 48,
    "kat144": 144,
}
KEYS = {"previous": "before", "standard": "after", "paper": "firstTrial"}


def summary(rows):
    result = {"n": len(rows)}
    for mode, key in KEYS.items():
        result[mode] = {
            "top1": sum(r["t"] == r[key][0] for r in rows),
            "top5": sum(r["t"] in r[key] for r in rows),
            "fixed": sum(r["before"][0] != r["t"] == r[key][0] for r in rows),
            "lost": sum(r["before"][0] == r["t"] != r[key][0] for r in rows),
        }
    return result


def groups(name, rows):
    result = {"all": summary(rows)}
    if name in ("omni", "outside"):
        for tag, dev in [("dev", True), ("remaining", False)]:
            result[tag] = summary([r for r in rows if (r["i"] % 20 < 8) == dev])
    if name in ("omni", "dev", "test"):
        for tag, range_ in [("hiragana", "ぁゖ"), ("katakana", "ァヺ")]:
            part = [r for r in rows if range_[0] <= LABELS[r["t"]] <= range_[1]]
            result[tag] = summary(part)
            if name == "omni":
                result[tag]["constrained"] = sum(r[tag] == r["t"] for r in part)
        if name == "omni":
            result["kanaOnly"] = sum(r["kana"] == r["t"] for r in rows)
    if name == "tomoe":
        result["kanji"] = summary([r for r in rows if ord(LABELS[r["t"]]) >= 0x4E00])
    if name in ("dev", "test"):
        info = np.load(ROOT / f"{name}-meta.npy")
        writers = np.unique(info[:, 3])
        assert len(info) == len(rows)
        result["writers"] = [
            summary([r for r in rows if info[r["i"], 3] == v]) for v in writers
        ]
        result["pages"] = len(np.unique(info[:, 0]))
    return result


def main():
    stats = {}
    with (ROOT / "predictions.csv").open("w", encoding="utf-8-sig", newline="") as fp:
        csvout = csv.writer(fp)
        csvout.writerow(
            ["source", "index", "truth", "previous_top5", "standard_top5", "paper_top5"]
        )
        for name, n in SIZES.items():
            rows = json.loads((ROOT / f"result-{name}.json").read_text())
            src = (
                ROOT
                if name in ("dev", "test", "lef", "kat144")
                else Path("cache/refined")
            )
            assert [r["i"] for r in rows] == list(range(n))
            assert [r["t"] for r in rows] == json.loads(
                (src / f"{name}.json").read_text()
            )
            for r in rows:
                for key in KEYS.values():
                    assert len(set(r[key])) == len(r[key]) == 5
                    assert all(0 <= c < len(LABELS) for c in r[key])
                csvout.writerow(
                    [
                        name,
                        r["i"],
                        LABELS[r["t"]],
                        *[" ".join(LABELS[c] for c in r[key]) for key in KEYS.values()],
                    ]
                )
            stats[name] = groups(name, rows)
            print(name, n, *(stats[name]["all"][key]["top1"] for key in KEYS))
    (ROOT / "scores.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
