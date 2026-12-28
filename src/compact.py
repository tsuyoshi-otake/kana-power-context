"""Build deployable compressed models from the published training artifacts.

Original files are kept intact. The lossless mode changes only storage and
checks every reconstructed array. Compact reduces residual banks per layer.
"""

from pathlib import Path
import argparse
import numpy as np

ROOT = Path("models")
FILES = ("power_ascii", "fold5", "hi_5", "language", "cloze", "long")
# Ordered from the first convolution block to the last, then the dense layer.
BLOCKS = (6, 6, 5, 3, 3, 4)
AUX_BANKS = 7
TEXT_BANKS = 5
MIN_COUNT = 3


def varints(numbers):
    encoded = bytearray()
    for x in numbers.tolist():
        if x < 0:
            raise ValueError("expected nonnegative deltas")
        while x >= 128:
            encoded.append(128 | (x & 127))
            x >>= 7
        encoded.append(x)
    return np.frombuffer(encoded, np.uint8)


def unvarints(a):
    values = []
    partial = shift = 0
    for byte in a.tolist():
        partial |= (byte & 127) << shift
        if byte < 128:
            values.append(partial)
            partial = shift = 0
        else:
            shift += 7
            if shift > 56:
                raise ValueError("oversize integer")
    if shift:
        raise ValueError("truncated integer")
    return np.asarray(values, dtype=np.int64)


def pack_lm(model, minimum):
    from textfit import V, G

    amp, block, q = model["amp"], model["block"], model["q"]
    # Keep every unigram and bigram. Only trim infrequent trigram blocks.
    keep = (block // G >= V * V) | (amp >= round(np.log2(minimum + 1) * 12))
    rows = np.column_stack((amp[keep], q[keep]))
    unique, inv, counts = np.unique(rows, axis=0, return_inverse=True, return_counts=True)
    order = np.argsort(-counts, kind="stable")
    ids = np.argsort(order)[inv]
    return dict(
        delta=varints(np.diff(block[keep], prepend=0)),
        ids=varints(ids),
        values=unique[order],
        g=model["g"],
    )


def unpack_lm(packed):
    rows = packed["values"][unvarints(packed["ids"])]
    block = np.cumsum(unvarints(packed["delta"]))
    if len(block) != len(rows):
        raise ValueError("incomplete language table")
    return dict(amp=rows[:, 0], q=rows[:, 1:], block=block, g=packed["g"])


def truncate(name, arrays, lossless):
    if name == "language":
        return pack_lm(arrays, 1 if lossless else MIN_COUNT)
    out = arrays.copy()
    if lossless:
        return out
    for k, v in arrays.items():
        if name == "power_ascii":
            if k.endswith((".seed", ".gain")):
                group = int(k.split(".")[1]) if k.startswith("features.") else 5
                out[k] = v[: BLOCKS[group]]
        elif len(k) > 1 and k.endswith(("q", "g")) and v.shape[0] == 10:
            out[k] = v[: TEXT_BANKS if name in ("cloze", "long") else AUX_BANKS]
    return out


def export(name, folder, lossless=False):
    folder.mkdir(parents=True, exist_ok=True)
    with np.load(ROOT / (name + ".npz")) as src:
        original = dict(src)
    path = folder / (name + ".npz")
    np.savez_compressed(path, **truncate(name, original, lossless))
    if lossless:
        with np.load(path) as saved:
            restored = unpack_lm(saved) if name == "language" else dict(saved)
        assert original.keys() == restored.keys()
        for k in original:
            assert original[k].dtype == restored[k].dtype
            np.testing.assert_array_equal(original[k], restored[k])
    return path.stat().st_size


def eval_pair(variant):
    """Make small copies of the auxiliary models for the held-out fold only."""
    out = Path("cache/compact_eval")
    for name in (variant, "hi_" + (variant[4:] if variant.startswith("fold") else "base")):
        export(name, out)
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--lossless", action="store_true", help="retain all banks and verify every array"
    )
    args = ap.parse_args()
    folder = Path("cache/lossless") if args.lossless else ROOT / "compact"
    sizes = [export(name, folder, args.lossless) for name in FILES]
    print(dict(zip(FILES, sizes)))
    for caption, n in [("image", 3), ("joint", 5), ("given", 6)]:
        print(caption, sum(sizes[:n]), "bytes")
