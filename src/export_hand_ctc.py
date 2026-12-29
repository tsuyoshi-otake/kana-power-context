"""Fuse convolution and batch normalization, then encode via signed overflowing powers."""

import argparse
import hashlib
import json

import numpy as np
import torch
from torch import nn

from hand_ctc_data import ALPHABET, ROOT
from power import decode, encode
from train_hand_ctc import CTC
from train_hand_mask import Ink


def export(model, checkpoint, banks, stem):
    model.load_state_dict(
        torch.load(ROOT / checkpoint, map_location="cpu", weights_only=True)
    )
    model.eval()
    data = bytearray()
    for seq in model.children():
        for i in range(0, len(seq), 3):
            conv = seq[i]
            if i + 1 < len(seq):
                conv = torch.nn.utils.fusion.fuse_conv_bn_eval(conv, seq[i + 1])
                seq[i + 1] = nn.Identity()
            weight = conv.weight.detach().numpy().transpose(0, 2, 3, 1).copy()
            n = weight.shape[0]
            w = weight.reshape(n, -1)
            q, g, s = encode(w, "", banks)
            rebuilt = (
                decode(q, g, s, w.shape, "").reshape(weight.shape).transpose(0, 3, 1, 2)
            )
            seq[i] = conv
            conv.weight.copy_(torch.from_numpy(rebuilt))
            for v in [q, g, s, conv.bias.detach().numpy()]:
                data.extend(v.tobytes())
    (ROOT / f"{stem}.bin").write_bytes(data)
    h = hashlib.sha256(data).hexdigest()
    print(stem, len(data), h)
    return h


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--epoch", type=int, default=12)
    parser.add_argument("--banks", type=int, default=16)
    opts = parser.parse_args()
    torch.set_num_threads(2)
    torch.manual_seed(0)
    with torch.no_grad():
        ctc = CTC()
        ink = Ink()
        line = export(ctc, f"epoch{opts.epoch}.pt", opts.banks, "hand-ctc")
        mask = export(ink, "ink.pt", opts.banks, "hand-ink")
        config = {"alphabet": ALPHABET, "banks": opts.banks, "line": line, "mask": mask}
        (ROOT / "hand-ctc-config.js").write_text(
            "export const config = "
            + json.dumps(config, separators=(",", ":"), ensure_ascii=False)
            + ";\n"
        )
        from rapidfuzz.distance.Levenshtein import distance

        data = np.load(ROOT / "ctc5.npz")
        y = data["y"][-960:]
        prediction = ctc(torch.tensor(data["x"][-960:, None]).float() / 255)[
            :, :, : len(ALPHABET)
        ].argmax(2)
        errors = 0
        for out, t in zip(prediction, y, strict=True):
            result = [
                k
                for j, k in enumerate(out.tolist())
                if k and (not j or k != out[j - 1])
            ]
            errors += distance(result, t[t > 0].tolist())
        print("Validation", errors, np.count_nonzero(y))
        test = (
            torch.arange(32 * 64).view(1, 1, 32, 64).float().mul(13).remainder(31) / 30
        )
        print(
            "Line reference",
            ctc(test)[0, 7, [0, 1, 5, 11, 157, 244, 358, 382, 383]].tolist(),
        )
        print(
            "Mask reference",
            ink(torch.nn.functional.pad(test, (20, 20, 20, 20)))[
                0, 0, 32, 37:45
            ].tolist(),
        )


if __name__ == "__main__":
    main()
