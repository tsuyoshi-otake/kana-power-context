"""Writer-disjoint folds. Keep copies of similar material in the same group."""

import json
from collections import defaultdict
from pathlib import Path

from rapidfuzz.distance.Levenshtein import normalized_similarity

from score import normalize


def split(refs):
    writers = sorted({r["writer"] for r in refs})
    ids = {w: w for w in writers}
    text = [normalize(r["text"]).replace("\n", "") for r in refs]
    for k, a in enumerate(text):
        for j, b in enumerate(text[:k]):
            if normalized_similarity(a, b, score_cutoff=0.65) < 0.65:
                continue
            u = ids[refs[k]["writer"]]
            v = ids[refs[j]["writer"]]
            if u != v:
                ids = {w: min(u, v) if key in (u, v) else key for w, key in ids.items()}
    blocks = defaultdict(list)
    for i, r in enumerate(refs):
        blocks[ids[r["writer"]]].append(i)
    folds = [[] for _ in range(5)]
    for key, items in sorted(blocks.items(), key=lambda p: (-len(p[1]), p[0])):
        min(folds, key=len).extend(items)
    return [sorted(f) for f in folds]


if __name__ == "__main__":
    print(
        json.dumps(split(json.loads((Path(__file__).parent / "ref.json").read_text())))
    )
