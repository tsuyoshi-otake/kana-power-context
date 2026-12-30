"""Prepare 18 print controls with Pillow only, without loading any OCR package."""

import json
import runpy
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# Generate the 12 print controls and reuse the verified Noto CJK folder.
# Pass a font directory as argv[1] if not using the system fonts on Debian.
fonts = runpy.run_path("benchmarks/print_inputs.py")["fonts"]

# Match print_controls in benchmarks/yomi.py for the six original documents.
# print.cjs checks every image against its previously published pixel hash.
out = Path("cache/comparison")
out.mkdir(exist_ok=True, parents=True)
font = ImageFont.truetype(
    str(fonts / "NotoSansCJK-Regular.ttc"), 39, index=0, layout_engine=ImageFont.Layout.BASIC
)
for name in ("pages", "holdout"):
    for page in json.loads(Path(f"benchmarks/{name}.json").read_text(encoding="utf8")):
        image = Image.new("RGBA", (800, 1132), "white")
        draw = ImageDraw.Draw(image)
        for i, line in enumerate(page["lines"]):
            draw.text((80, 90 + 78 * i), line, fill=(24, 24, 24), font=font, anchor="lt")
        (out / (page["id"] + "-print.rgba")).write_bytes(image.tobytes())
