"""Inspect one byte from the real Japanese classifier."""

import argparse
import numpy as np
import json
from pathlib import Path
from power import powers

ap = argparse.ArgumentParser()
ap.add_argument("--group", type=int, default=0)
ap.add_argument("--feature", type=int, default=0)
ap.add_argument("--char", help="optional replacement character to inspect")
args = ap.parse_args()
if not (0 <= args.group < 655 and 0 <= args.feature < 768):
    ap.error("group 0..654, feature 0..767")
q = np.load("models/power_ascii.npz")["readout"]
labels = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text("utf8"))
b = int(q[args.group, args.feature])
print("モデルの先頭64文字", q[0, :64].tobytes().decode("ascii"))
print("位置", args.group, args.feature, "保存された文字", repr(chr(b)), b)
if args.char is not None:
    if len(args.char) != 1 or ord(args.char) > 255:
        ap.error("specify one byte")
    b = ord(args.char)
    print("比較用の文字", repr(args.char), b)
print("  冪   文字        符号付き下位64ビット                     制限なし")
for j, v in enumerate(powers()[b]):
    idx = 10 * args.group + j
    print(f"{j + 11:4d}   {labels[idx] if idx < 6541 else '未使用':6s} {v:21d}  {b ** (11 + j):d}")
