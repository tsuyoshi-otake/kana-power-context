"""Score the experimental SDK and diagnose the same horizontal lines in both runs."""

import json
import re
from collections import Counter

import diagnose
import line_boxes
import positions

import score
from score import BASE, distance, normalize


def load(name):
    return json.loads((BASE / name).read_text(encoding="utf-8"))


def aligned(refs, old, new, boxes):
    # Freeze the set of rows and row indices using the older geometry only.
    # This is a post-hoc diagnostic, not a filter on the main benchmark.
    groups = {"alphanumeric": Counter(), "other": Counter()}
    pages = load("ref.json")
    assert len(refs) == len(pages)
    for i, (regions, ref) in enumerate(zip(refs, pages)):
        if ref["vertical"]:
            continue
        target = normalize(ref["text"]).split("\n")
        assert len(regions) == len(target)
        predicted = [line_boxes.envelope(row) for row in load(f"{boxes}/{i}.json")]
        rows = []
        for folder in (old, new):
            text = normalize(load(f"{folder}/{i}.json")["text"])
            rows.append(text.split("\n") if text else [])
            assert len(rows[-1]) == len(predicted)
        links = [
            (j, k)
            for j, p in enumerate(predicted)
            for k, g in enumerate(regions)
            if line_boxes.iou(p, g) >= 0.75
        ]
        assert len({j for j, _ in links}) == len({k for _, k in links}) == len(links)
        for j, k in links:
            truth = target[k]
            has_latin = re.search("[0-9a-zA-Z]", truth)
            group = groups["alphanumeric" if has_latin else "other"]
            group["lines"] += 1
            group["length"] += len(truth)
            for name, lines in zip(("original", "refined"), rows):
                group[name + "_matching_length"] += int(len(lines[j]) == len(truth))
                group[name + "_edits"] += distance(lines[j], truth)
    for group in groups.values():
        for name in ("original", "refined"):
            group[name + "_micro_cer"] = round(
                group[name + "_edits"] / group["length"], 8
            )
    return groups


def report(old="hand", new="refined", boxes="boxes", new_boxes="refined-boxes"):
    refs = list(line_boxes.references(horizontal_order=True))
    return {
        "scores": score.evaluate(new),
        "diagnostics": diagnose.run(old, new),
        "positions": positions.measure(new),
        "horizontal_fixed_cohort": aligned(refs, old, new, boxes),
        "line_regions": line_boxes.evaluate(refs, new_boxes),
    }


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
