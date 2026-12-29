"""Post-hoc diagnostics only. Never import this file from inference."""

import hashlib
import json
import math
import sys
from collections import Counter

from rapidfuzz.distance import Levenshtein

from score import BASE, assess, normalize, summarize


def upper_bound(pred, target):
    # Unit insert/delete costs, and minimum substitution cost over the symbols
    # at one *fixed* position. No language/sequence constraints in this bound.
    alternatives = []
    for i, row in enumerate(pred["candidates"]):
        if i:
            alternatives.append({"\n"})
        for item in row:
            options = set(map(normalize, item))
            assert options and all(len(c) == 1 for c in options)
            alternatives.append(options)
    result = list(range(len(target) + 1))
    for options in alternatives:
        new = [result[0] + 1]
        for j, char in enumerate(target):
            new.append(
                min(result[j + 1] + 1, new[j] + 1, result[j] + int(char not in options))
            )
        result = new
    return result[-1]


def kind(char):
    if char == "\n":
        return "line_break"
    if "0" <= char <= "9":
        return "digit"
    if char.isascii() and char.isalpha():
        return "latin"
    if "\u3041" <= char <= "\u309f":
        return "hiragana"
    if "\u30a1" <= char <= "\u30ff" and char != "・":
        return "katakana"
    if "\u3400" <= char <= "\u9fff" or ord(char) >= 0x20000:
        return "han"
    return "symbols_other"


def run(old, new):
    refs = json.loads((BASE / "ref.json").read_text(encoding="utf-8"))
    dev = set(json.loads((BASE / "subset.json").read_text(encoding="utf-8")))
    writers = {refs[k]["writer"] for k in dev}
    independent = [i for i, ref in enumerate(refs) if ref["writer"] not in writers]
    assert len(refs) == 1065
    edits = Counter()
    categories = Counter()
    totals = Counter()
    diff = Counter()
    bounds = []
    scores = [[], []]
    hashes = [hashlib.sha256(), hashlib.sha256()]
    for i, ref in enumerate(refs):
        for b, folder in enumerate([old, new]):
            raw = (BASE / folder / f"{i}.json").read_bytes()
            pred = json.loads(raw)
            hashes[b].update(
                (json.dumps(pred["text"], ensure_ascii=False) + "\n").encode()
            )
            scores[b].append(assess(pred, ref))
        truth, text = normalize(ref["text"]), normalize(pred["text"])
        decoded = "\n".join("".join(x[0] for x in row) for row in pred["candidates"])
        assert decoded == pred["text"]
        totals.update(map(kind, truth))
        a, b = (row[-1]["score"] for row in scores)
        diff["better" if b > a else "worse" if b < a else "same"] += 1
        for op, src, dst in Levenshtein.editops(truth, text):
            edits[op] += 1
            if op != "insert":
                categories[kind(truth[src])] += 1
        errors = upper_bound(pred, truth)
        assert errors <= scores[1][-1]["edits"]
        bounds.append(max(0, 1 - errors / len(truth)))
    assert sum(edits.values()) == sum(x["edits"] for x in scores[1])
    return dict(
        pages=len(refs),
        dev_writers=len(writers),
        all_writers=len({r["writer"] for r in refs}),
        unseen_writer_pages=len(independent),
        unseen_writers={
            tag: summarize([scores[b][i] for i in independent])
            for b, tag in enumerate(["baseline", "hand"])
        }
        if independent
        else {},
        pairwise=dict(diff),
        operations=dict(edits),
        reference_chars=dict(totals),
        substitutions_and_deletions=dict(categories),
        optimistic_fixed_top5=round(math.fsum(bounds) / len(refs), 8),
        text_hashes=[h.hexdigest() for h in hashes],
    )


if __name__ == "__main__":
    print(json.dumps(run(*sys.argv[1:]), indent=2))
