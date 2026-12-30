"""Pair all top-five readings by input index. Keep unrelated sets separate."""

import csv
import json
from pathlib import Path

from rerank import NAMES, ROOT, inputs


def load(path):
    return json.loads(path.read_text())


def stats(data):
    n = len(data)
    r = {"n": n}
    for mode in ("old", "new"):
        r[mode] = {
            "top1": sum(a[mode][0] == a["truth"] for a in data),
            "top5": sum(a["truth"] in a[mode] for a in data),
        }
    r["fixed"] = sum(a["old"][0] != a["truth"] == a["new"][0] for a in data)
    r["lost"] = sum(a["old"][0] == a["truth"] != a["new"][0] for a in data)
    r["changed"] = sum(a["old"][0] != a["new"][0] for a in data)
    r["changed_top5"] = sum(a["old"] != a["new"] for a in data)
    assert r["fixed"] - r["lost"] == r["new"]["top1"] - r["old"]["top1"]
    return r


def assess(labels, name):
    tag = "printed" if name == "png" else name
    truth = load(inputs(tag).with_suffix(".json"))
    before = load(ROOT / f"{name}.short")
    after = load(ROOT / f"{name}.ranked")
    rows = []
    for i, (t, u, v) in enumerate(zip(truth, before, after, strict=True)):
        assert len(v) == len(set(v)) == 5
        assert len(u) >= 5 and len(u) == len(set(u))
        if name != "png":
            assert v[0] in u
        assert v == [v[0]] + [c for c in u[:5] if c != v[0]][:4]
        rows.append(
            {
                "source": name,
                "index": i,
                "truth": labels[t],
                "old": u[:5],
                "new": v,
            }
        )
    # When prior paired outputs are present, check every old prediction, not just its count.
    ref = Path(f"cache/adapt/result-{name}.json")
    if ref.exists() and name != "png":
        for i, (row, r) in enumerate(zip(rows, load(ref), strict=True)):
            assert i == r["i"] and labels[r["t"]] == row["truth"]
            assert row["old"] == [labels[k] for k in r["after"]]
    s = {"all": stats(rows)}
    if name in ["printed", "png", "size48", "size67", "size112", "near"]:
        step = len(rows) // 4
        for i, face in enumerate(
            ("Sans Regular", "Sans Bold", "Serif Regular", "Serif Bold")
        ):
            s[face] = stats(rows[i * step : (i + 1) * step])
    if name == "near":
        for name1, a, b in [("small", 0, 24), ("similar", 24, 44), ("common", 44, 80)]:
            s[name1] = stats([r for r in rows if a <= r["index"] % 80 < b])
    if name == "tomoe":
        s["kanji"] = stats([r for r in rows if ord(r["truth"]) >= 0x4E00])
    if name in [
        "omni",
        "test",
        "printed",
        "mplus",
        "shippori",
        "png",
        "size48",
        "size67",
        "size112",
    ]:
        for tag, cs in [("hiragana", "ぁゖ"), ("katakana", "ァヺ")]:
            s[tag] = stats([r for r in rows if cs[0] <= r["truth"] <= cs[-1]])
    print(name, s["all"])
    return s, rows


def main():
    labels = load(Path("data/KanjiDNN_v4_classes.json"))
    scores = {}
    data = []
    for name in [*NAMES, "png"]:
        scores[name], rows = assess(labels, name)
        data.extend(rows)
    (ROOT / "scores.json").write_text(
        json.dumps(scores, ensure_ascii=False, indent=2) + "\n"
    )
    for which in ["predictions", "changes"]:
        with (ROOT / f"{which}.csv").open("w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f)
            w.writerow(["source", "index", "truth", "prior_top5", "new_top5"])
            for r in data:
                if which == "changes" and r["old"][0] == r["new"][0]:
                    continue
                w.writerow(
                    [
                        r["source"],
                        r["index"],
                        r["truth"],
                        " ".join(r["old"]),
                        " ".join(r["new"]),
                    ]
                )


if __name__ == "__main__":
    main()
