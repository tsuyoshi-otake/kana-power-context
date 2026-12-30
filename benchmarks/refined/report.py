"""Validate the evaluation partitions and report paired outcomes."""

import csv
import json
from pathlib import Path

ROOT = Path("cache/refined")
LABELS = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text())


def summary(rows):
    def hits(k):
        return sum(r["t"] == r[k][0] for r in rows)

    def top5(k):
        return sum(r["t"] in r[k] for r in rows)

    return {
        "n": len(rows),
        "baseline": hits("before"),
        "refined": hits("after"),
        "gain": sum(r["before"][0] != r["t"] == r["after"][0] for r in rows),
        "loss": sum(r["before"][0] == r["t"] != r["after"][0] for r in rows),
        "top5Before": top5("before"),
        "top5After": top5("after"),
        "retries": sum(r["calls"] - 1 for r in rows),
    }


def unique_extra(rows):
    """Exclude exact 64 px matches with older handwriting sets and within extra."""

    def pixels(tag):
        with (ROOT / f"{tag}.x").open("rb") as source:
            while block := source.read(4096):
                assert len(block) == 4096
                yield block

    known = {x for tag in ("omni", "outside", "tomoe", "fresh") for x in pixels(tag)}
    seen = set()
    unique = []
    overlap = 0
    for r, x in zip(rows, pixels("extra"), strict=True):
        if x in known:
            overlap += 1
        elif x not in seen:
            seen.add(x)
            unique.append(r)
    return {
        "earlier_matches": overlap,
        "repeats": len(rows) - overlap - len(unique),
        **summary(unique),
    }


def groups(rows):
    return {
        k: summary(v)
        for k, v in {
            "all": rows,
            "dev": [r for r in rows if r["dev"]],
            "reserved": [r for r in rows if not r["dev"]],
        }.items()
        if v
    }


all_rows, results = [], {}
for name, n in (
    ("omni", 1820),
    ("outside", 1000),
    ("tomoe", 3035),
    ("fresh", 920),
    ("extra", 3680),
    ("printed", 584),
):
    rows = [
        dict(name=name, **r)
        for f in sorted(ROOT.glob("strokes/eval-" + name + "*.json"))
        for r in json.loads(f.read_text())
    ]
    rows.sort(key=lambda r: r["i"])
    assert [r["i"] for r in rows] == list(range(n)), (
        "Missing or duplicate samples for " + name
    )
    assert [r["t"] for r in rows] == json.loads((ROOT / (name + ".json")).read_text())
    for r in rows:
        i = r["i"]
        dev = (
            i % 5 < 2 if name == "tomoe" else name in ("omni", "outside") and i % 20 < 8
        )
        assert r["dev"] == dev and r["calls"] in (1, 2)
        for k in ("before", "after"):
            assert len(set(r[k])) == len(r[k]) == 5 and all(
                0 <= c < len(LABELS) for c in r[k]
            )
    g = groups(rows)
    if name == "omni":
        g.update(hiragana=summary(rows[:920]), katakana=summary(rows[920:]))
    if name == "extra":
        g["unique64"] = unique_extra(rows)
    if name == "outside":
        g.update(plain=summary(rows[:920]), voiced=summary(rows[920:]))
    if name == "tomoe":
        g.update(kanji=summary([r for r in rows if ord(LABELS[r["t"]]) >= 0x4E00]))
    if name in ("omni", "outside", "fresh", "extra"):
        g["kana_only"] = sum(r["kana"] == r["t"] for r in rows)
        hira = rows[:920] if name == "omni" else rows
        g["hiragana_only"] = sum(r["hiragana"] == r["t"] for r in hira)
        if name == "omni":
            g["katakana_only"] = sum(r["katakana"] == r["t"] for r in rows[920:])
    results[name] = g
    all_rows.extend(rows)
    print(name, g["all"])

results["handwriting"] = groups(
    [r for r in all_rows if r["name"] not in ("printed", "extra")]
)
print("Reserved, handwriting", results["handwriting"]["reserved"])
(ROOT / "strokes/scores.json").write_text(json.dumps(results, indent=2) + "\n")
with (ROOT / "strokes/predictions.csv").open("w", newline="") as file:
    w = csv.writer(file)
    w.writerow(
        [
            "source",
            "index",
            "part",
            "label_id",
            "baseline_id",
            "refined_id",
            "baseline_top5",
            "refined_top5",
            "calls",
            "kana_id",
            "hiragana_id",
            "katakana_id",
            "truth",
            "baseline_choices",
            "refined_choices",
        ]
    )
    for r in all_rows:
        w.writerow(
            [
                r["name"],
                r["i"],
                "dev" if r["dev"] else "reserved",
                r["t"],
                r["before"][0],
                r["after"][0],
                " ".join(map(str, r["before"])),
                " ".join(map(str, r["after"])),
                r["calls"],
                r.get("kana", ""),
                r.get("hiragana", ""),
                r.get("katakana", ""),
                LABELS[r["t"]],
                " ".join(LABELS[i] for i in r["before"]),
                " ".join(LABELS[i] for i in r["after"]),
            ]
        )
