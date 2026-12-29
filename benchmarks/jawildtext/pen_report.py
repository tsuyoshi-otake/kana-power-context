"""Out-of-fold scores only. Every page uses a model trained without its writer."""

import json
from collections import defaultdict
from statistics import fmean

import diagnose
import line_boxes
import positions
from writer_folds import split

import score


def writer_comparison():
    """Give every writer the same weight, regardless of page count."""
    groups = defaultdict(list)
    refs = json.loads((score.BASE / "ref.json").read_text(encoding="utf-8"))
    for i, ref in enumerate(refs):
        values = []
        for folder in ("ctc", "pen"):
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
        "ctc": round(fmean(a for a, _ in scores), 8),
        "pen": round(fmean(b for _, b in scores), 8),
    }


def groups():
    refs = json.loads((score.BASE / "ref.json").read_text(encoding="utf-8"))
    folds = split(refs)
    assert folds == json.loads((score.BASE / "folds.json").read_text())
    assert sorted(idx for group in folds for idx in group) == list(range(len(refs)))
    for f, ids in enumerate(folds):
        excluded = set(ids)
        seen = {r["writer"] for i, r in enumerate(refs) if i not in excluded}
        test = {refs[i]["writer"] for i in ids}
        assert seen.isdisjoint(test)
        metrics = {}
        for version in ["ctc", "pen"]:
            values = [
                score.assess(
                    json.loads(
                        (score.BASE / version / f"{i}.json").read_text(encoding="utf-8")
                    ),
                    refs[i],
                )
                for i in ids
            ]
            metrics[version] = score.summarize(values)
        yield dict(fold=f, train_writers=len(seen), test_writers=len(test), **metrics)


def report():
    # The historic 32-page development split is unrelated to writer folds.
    # Avoid labeling its complement "unseen" in this cross-validation report.
    scores = score.evaluate("pen")
    summaries = diagnose.run("ctc", "pen")
    for key in ("dev32", "reserved1033"):
        scores.pop(key)
    for key in ("dev_writers", "unseen_writer_pages", "unseen_writers"):
        summaries.pop(key)
    return {
        "folds": list(groups()),
        "scores": scores,
        "diagnostics": summaries,
        "by_writer": writer_comparison(),
        "positions": positions.measure("pen"),
        "line_regions": line_boxes.evaluate(list(line_boxes.references()), "pen-boxes"),
    }


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
