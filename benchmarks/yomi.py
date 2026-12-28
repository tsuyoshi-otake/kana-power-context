
"""Run the pinned CPU comparator on locally generated inputs, from the repository root."""
import hashlib
import json
import sys
from importlib.metadata import version
from pathlib import Path

import cv2
import numpy as np
import torch
from huggingface_hub import hf_hub_download
from PIL import Image, ImageDraw, ImageFont
from yomitoku import DocumentAnalyzer

ROOT = Path("cache/comparison")
HOLDOUT = "--holdout" in sys.argv
SPECS = json.loads(Path("benchmarks/holdout.json" if HOLDOUT else "benchmarks/pages.json").read_text(encoding="utf8"))
REVISIONS = {
    "text_detector": ("text-detector-dbnet-v2_1", "3ac8375d1fd124e8074b013a32f2085d1199654c"),
    "text_recognizer": ("text-recognizer-parseq-middle-dynw-v5", "cfe941a992ba3eedbdd3d54ef22ef34d39a88fa7"),
    "layout_parser": ("layout-parser-rtdtrv2-v2", "6772f1b6ea5b694da2e8fe19cf6d38f453822616"),
    "table_structure_recognizer": ("table-structure-recognizer-rtdtrv2-open-beta", "91103cbcefc7f9d0ba8234fd3caba28b6d564a46"),
}


def config(key):
    name, revision = REVISIONS[key]
    path = hf_hub_download(f"KotaroKinoshita/yomitoku-{name}", "model.safetensors", revision=revision)
    cfg = ROOT / f"{key}.yaml"
    cfg.write_text("hf_hub_repo: " + json.dumps(str(Path(path).parent.absolute())) + "\n", encoding="utf8")
    return {"path_cfg": str(cfg)}


def print_controls(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != "b76b0433203017ca80401b2ee0dd69350349871c4b19d504c34dbdd80541690a":
        raise ValueError("Use NotoSansCJK-Regular.ttc from fonts-noto-cjk as documented")
    font = ImageFont.truetype(str(path), 39, index=0, layout_engine=ImageFont.Layout.BASIC)
    for page in SPECS:
        img = Image.new("RGBA", (800, 1132), "white")
        draw = ImageDraw.Draw(img)
        for i, line in enumerate(page["lines"]):
            draw.text((80, 90 + 78 * i), line, fill=(24, 24, 24), font=font, anchor="lt")
        (ROOT / (page["id"] + "-print.rgba")).write_bytes(img.tobytes())


def ordered(doc):
    # Preserve document order. If a list was treated as a table, retain its text.
    items = [(p.order, p.contents) for p in doc.paragraphs]
    for table in doc.tables:
        rows = {}
        for c in sorted(table.cells, key=lambda v: (v.row, v.col)):
            rows.setdefault(c.row, []).append(c.contents or "")
        items.append((table.order, "\n".join("".join(row) for row in rows.values())))
    return "\n".join(value for _, value in sorted(items, key=lambda item: item[0])).splitlines()


def run():
    if version("yomitoku") != "0.16.3":
        raise RuntimeError("This benchmark pins yomitoku==0.16.3")
    ROOT.mkdir(parents=True, exist_ok=True)
    args = [arg for arg in sys.argv[1:] if arg != "--holdout"]
    print_controls(Path(args[0] if args else "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"))
    torch.set_num_threads(3)
    configs = {
        "ocr": {key: config(key) for key in ("text_detector", "text_recognizer")},
        "layout_analyzer": {key: config(key) for key in ("layout_parser", "table_structure_recognizer")},
    }
    analyze = DocumentAnalyzer(device="cpu", configs=configs)
    for kind in ("pen", "print"):
        for page in SPECS:
            name = page["id"] + "-" + kind
            raw = (ROOT / (name + ".rgba")).read_bytes()
            image = np.frombuffer(raw, np.uint8).reshape(1132, 800, 4)
            doc = analyze(cv2.cvtColor(image, cv2.COLOR_RGBA2BGR))[0]
            # Diagnostic for these one-column pages only. Separating detector
            # boxes from paragraph order shows whether an error came from layout.
            boxes = sorted(doc.words, key=lambda w: (
                sum(pt[1] for pt in w.points) / len(w.points), min(pt[0] for pt in w.points)
            ))
            output = {
                "sha256": hashlib.sha256(raw).hexdigest(), "lines": ordered(doc),
                "boxes": [w.content or "" for w in boxes],
            }
            doc.to_markdown(str(ROOT / (name + ".md")), export_figure=False)
            (ROOT / (name + ".yomi.json")).write_text(json.dumps(output, ensure_ascii=False), encoding="utf8")
            print(name, len(output["lines"]), "lines", flush=True)


if __name__ == "__main__":
    run()
