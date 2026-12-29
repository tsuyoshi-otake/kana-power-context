"""Page score for JaWildText, llm-jp-eval-mm at 677ebdd6. Only score saved predictions."""

import argparse
import json
import math
import re
import unicodedata
from pathlib import Path

from rapidfuzz.distance.Levenshtein import distance

BASE = Path(__file__).resolve().parent
TEX = set(
    "nabla natural nearrow neg neq newline ne ngeq ngtr ni nleq nless nmid not notin nparallel nsubseteq nsupseteq nu nwarrow".split()
)


def normalize(text):
    t = unicodedata.normalize("NFKC", text or "")
    t = re.sub(r"\\(n[a-zA-Z]*)", lambda m: m[0] if m[1] in TEX else "\n" + m[1][1:], t)
    return re.sub(r"[^\S\n]+", "", t.replace("\r\n", "\n"))


def assess(pred, ref):
    gt, out = normalize(ref["text"]), normalize(pred["text"])
    assert gt, "empty JaWildText label"
    edits = distance(gt, out)
    return {
        "score": max(0.0, 1 - edits / len(gt)),
        "length": len(gt),
        "edits": edits,
        "lines": int(len(gt.split("\n")) == len(out.split("\n")) and bool(out)),
        "blank": int(not out),
        "exact": int(edits == 0),
        "axis": int(pred.get("vertical", False) == ref["vertical"]),
    }


def summarize(metrics):
    count = len(metrics)
    sums = {k: math.fsum(x[k] for x in metrics) for k in metrics[0]}
    return dict(
        pages=count,
        score=round(sums["score"] / count, 8),
        micro_cer=round(sums["edits"] / sums["length"], 8),
        **{k: int(v) for k, v in sums.items() if k != "score"},
    )


def evaluate(folder, dev_only=False):
    refs = json.loads((BASE / "ref.json").read_text(encoding="utf-8"))
    if folder == "sdk":
        if dev_only:
            raise ValueError("sdk uses all held-out fold 0 pages")
        idx = json.loads((BASE / "folds.json").read_text(encoding="utf-8"))[0]
        assert len(idx) == len(set(idx)) == 213
        groups = {"fold0": idx}
    else:
        dev = set(json.loads((BASE / "subset.json").read_text(encoding="utf-8")))
        idx = sorted(dev) if dev_only else list(range(len(refs)))
        assert len(idx) == (32 if dev_only else 1065)
        groups = {"dev32": sorted(dev)}
        if not dev_only:
            groups.update(all=idx, reserved1033=[k for k in idx if k not in dev])
    props = {
        k: assess(
            json.loads((BASE / folder / f"{k}.json").read_text(encoding="utf-8")),
            refs[k],
        )
        for k in idx
    }
    for name, cond in [("horizontal", False), ("vertical", True)]:
        groups[name] = [k for k in idx if refs[k]["vertical"] == cond]
    for medium in sorted({x["medium"] for x in refs}):
        groups["tool_" + medium] = [k for k in idx if refs[k]["medium"] == medium]
    return {
        key: summarize([props[k] for k in items])
        for key, items in groups.items()
        if items
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", nargs="+")
    parser.add_argument("--dev", action="store_true")
    args = parser.parse_args()
    print(
        json.dumps({name: evaluate(name, args.dev) for name in args.folder}, indent=2)
    )
