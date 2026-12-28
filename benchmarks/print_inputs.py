"""Generate print-only checks independently of both OCR engines."""
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

fonts = Path(sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/opentype/noto")
out = Path("cache/print")
out.mkdir(exist_ok=True, parents=True)
cases = json.loads(Path("benchmarks/print-pages.json").read_text(encoding="utf8"))

for face, size, digest in [
    ("NotoSansCJK-Regular", 39, "b76b0433203017ca80401b2ee0dd69350349871c4b19d504c34dbdd80541690a"),
    ("NotoSerifCJK-Regular", 35, "5d9c31a059600193c9d7968a998bde886ccdc77e934006ad243b41794c496a7d"),
    ("NotoSansCJK-Bold", 32, "faa5f3656a78b2e2d450d27fe8382c778bc2b6bb5ea29c986664a6a435056ceb"),
]:
    path = fonts / (face + ".ttc")
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected font file {path}")
    font = ImageFont.truetype(str(path), size, index=0, layout_engine=ImageFont.Layout.BASIC)
    for case in cases:
        if case.get("size", size) != size:
            continue
        paper = Image.new("RGBA", (800, 1132), "white")
        draw = ImageDraw.Draw(paper)
        for i, line in enumerate(case["lines"]):
            xy = (48, 164 + i * 86)
            box = draw.textbbox(xy, line, font=font, anchor="ls")
            if not (0 < box[0] < box[2] < paper.width and 0 < box[1] < box[3] < paper.height):
                raise ValueError(f"Line outside image in {case['id']}")
            draw.text(xy, line, font=font, fill=(24, 24, 24), anchor="ls")
        (out / f"{case['id']}-{size}.rgba").write_bytes(paper.tobytes())
