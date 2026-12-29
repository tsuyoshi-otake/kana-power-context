"""Character-count and line-break diagnostics. No character boxes in the references."""
import json
import sys
from statistics import fmean

from score import BASE, assess, distance, normalize


def shape(text):
    # Relabel each non-break slot optimally: its contents can always match
    # any aligned non-break reference symbol. Slot counts must stay fixed.
    return "".join("|" if c == "\n" else "x" for c in text)


def measure(folder):
    refs = json.loads((BASE / "ref.json").read_text(encoding="utf-8"))
    errors, bounds, slots, pages = [], [], [], []
    for i, ref in enumerate(refs):
        pred = json.loads((BASE / folder / f"{i}.json").read_text(encoding="utf-8"))
        target = normalize(ref["text"])
        text = normalize(pred["text"])
        cells = pred["candidates"]
        assert len(text) == sum(map(len, cells)) + max(len(cells) - 1, 0)
        metric = assess(pred, ref)
        residual = distance(shape(target), shape(text))
        assert residual <= metric["edits"]
        errors.append(residual)
        bounds.append(max(0, 1 - residual / len(target)))
        slots.append(abs(len(text.replace("\n", "")) - len(target.replace("\n", ""))))
        pages.append(metric["score"])
    return {
        "pages": len(pages),
        "score": round(fmean(pages), 8),
        "pages_matching_lengths_by_line": errors.count(0),
        "fixed_line_lengths_min_edits": sum(errors),
        "fixed_line_lengths_max_score": round(fmean(bounds), 8),
        "absolute_character_count_difference": sum(slots),
    }


if __name__ == "__main__":
    print(json.dumps({folder: measure(folder) for folder in sys.argv[1:]}, indent=2))
