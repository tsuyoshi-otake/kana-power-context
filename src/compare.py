"""Render glyphs for the font trials."""

from check_tomoe import *
import onnx
from onnx import numpy_helper
from fontTools.ttLib import TTFont
from PIL import ImageFont

SOURCES["Yomogi-Regular.ttf"] = (
    "https://raw.githubusercontent.com/google/fonts/main/ofl/yomogi/Yomogi-Regular.ttf",
    "ec280f473a03187292905618f24fdb08a6dcbf8620b52637e3b589fe745259b9",
)


def yomogi(path, labels):
    font = ImageFont.truetype(str(path), 120)
    lookup = TTFont(path).getBestCmap()
    for i, label in enumerate(labels[:-1]):
        if ord(label) not in lookup:
            continue
        im = Image.new("L", (200, 200), 255)
        ImageDraw.Draw(im).text((100, 100), label, font=font, fill=0, anchor="mm")
        a = preprocess(im)
        assert a.any()
        yield i, label, a
