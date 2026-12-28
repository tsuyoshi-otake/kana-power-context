"""Recognize individual files, sequences of character crops, or a single gap in known text."""

import argparse, json, sys
import numpy as np
from pathlib import Path
from PIL import Image
import torch
from aux_cache import model_pair, pair_response
from visual import make_session, load_model, logits, project
from dataset import labels, sample32, preprocess
from score import merge, candidates
from textfit import START, END, codes
from sequence import sequence
from tune import masked_guess
from cloze import Cloze
from longer import LongCloze
from language import LM
from lines import line_batch
from fit_eval import PARAM


def load_input(p):
    with Image.open(p) as im:
        rgba = im.convert("RGBA")
        bg = Image.new("RGBA", rgba.size, "white")
        bg.alpha_composite(rgba)
        return preprocess(bg)


class Recognizer:
    def __init__(self, tag="fold5", asm=False, threads=4, folder=Path("models"), aux_folder=None):
        torch.set_num_threads(threads)
        path = Path(folder) / "power_ascii.npz"
        self.sess = make_session(load_model(path, "asm" if asm else "numpy"), threads)
        self.aux = model_pair(tag, aux_folder or Path(folder))
        self.asm = asm
        self.q = np.load(path)["readout"]

    def scores(self, images, balanced=False):
        feat = logits(self.sess, images)
        if self.asm:
            from native import score

            base = np.stack([-score(self.q, t) for t in feat]).astype("f")
        else:
            base = feat @ project(self.q)[:6541].astype("f").T
        x = np.stack(list(map(sample32, images)))
        correction = pair_response(self.aux, x).mean(0)
        return merge(base, correction, *((0.125, 1.0, 0.0, 3.5) if balanced else PARAM))


def window(c, v, lm, cl):
    # A 9-letter window, score the fifth character using the other images only.
    cc = [c[:, j, : 48 if j == 4 else 10] for j in range(9)]
    vv = [v[:, j, : 48 if j == 4 else 10] for j in range(9)]
    u, path = sequence(lm, cc, vv)
    ctx = path[:, [2, 3, 5, 6]]
    return u + 0.5 * cl.boost(ctx, cc[4], 0.95)


def given(c, v, contexts, lm, cl, lo):
    x = contexts[:, [2, 3, 4, 5]]
    return (
        masked_guess(lm, x, c, v, (0.4, 0.8))
        + 0.3 * cl.boost(x, c, 0.95)
        + 0.2 * lo.boost(contexts, c, 0.95)
    )


def translate(row):
    return "".join(labels[int(i)] for i in row)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("images", nargs="+", help="one dark character on a light background per file")
    weights = ap.add_mutually_exclusive_group()
    weights.add_argument("--model-dir", type=Path, help="custom inference model directory")
    weights.add_argument(
        "--compact", action="store_true", help="use the smaller weights in models/compact"
    )
    ap.add_argument("--left", default=None)
    ap.add_argument("--right", default=None)
    ap.add_argument("--asm", action="store_true", help="Linux x86-64 with AVX, make first")
    ap.add_argument("--balanced", action="store_true", help="limit score changes to protect kanji")
    ap.add_argument(
        "--big-context",
        action="store_true",
        help="counterfactual without low-64-bit wrap in language output weights",
    )
    ap.add_argument(
        "--center", action="store_true", help="read the middle character from 9 character images"
    )
    args = ap.parse_args()
    contextual = args.left is not None or args.right is not None
    n = len(args.images)
    if contextual and n != 1:
        ap.error("use one image for a known context")
    if args.center and n != 9:
        ap.error("--center needs 9 images")
    a = np.stack([load_input(p) for p in args.images])
    folder = args.model_dir or (Path("models/compact") if args.compact else Path("models"))
    c, v = candidates(Recognizer(asm=args.asm, folder=folder).scores(a, args.balanced), 48)
    print("画像のみ", translate(c[:, 0]))
    if n == 1 and not contextual:
        print("上位候補", " ".join(labels[j] for j in c[0, :5]))
        return
    wrap = not args.big_context
    lm = LM(wrap, folder / "language.npz")
    cl = Cloze(wrap, folder)
    if contextual:
        left = ([START] * 4 + codes(args.left or "").tolist())[-4:]
        right = (codes(args.right or "").tolist() + [END] * 4)[:4]
        r = given(c, v, np.array([left + right]), lm, cl, LongCloze(wrap, folder))
        print("前後の文字を使用", " ".join(labels[i] for i in c[0, np.argsort(-r[0])[:5]]))
    elif args.center:
        r = window(c[None], v[None], lm, cl)
        print("中央の候補", " ".join(labels[i] for i in c[4, np.argsort(-r[0])[:5]]))
    else:
        p = line_batch(lm, cl, c[None, :, :10], v[None, :, :10])
        print("文字列全体", translate(p[0]))


if __name__ == "__main__":
    main()
