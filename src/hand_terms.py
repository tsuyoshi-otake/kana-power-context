"""Build a compact lexicon from the Mozc open source dictionaries.

The input hashes are recorded in results/mozc_sha256.json. Include
data/MOZC-LICENSE.txt and data/MOZC-DICTIONARY-NOTICE.txt with the output.
"""

import argparse
import collections
import hashlib
import json
import math
import re
import urllib.request
from pathlib import Path


def collect(data, hashes, labels):
    # Prefer common nouns to named entities, and reduce the effect of
    # single-syllable particles when ranking loanwords. Mozc costs are
    # conversion costs, not frequencies measured on the evaluation set.
    katakana = re.compile("[ァ-ヺー]{3,13}")
    han = re.compile("[一-龠]{2,}")
    pos_cost = {1923: 4300, 1924: 4000, 1922: 2100, 1921: 1500, 1920: 750, 1929: 720}
    words, pairs = {}, {}
    chars, occurrences, compounds = (
        collections.Counter(),
        collections.Counter(),
        collections.Counter(),
    )
    for name, digest in hashes.items():
        src = data / name
        if hashlib.sha256(src.read_bytes()).hexdigest() != digest:
            raise ValueError("Mozc snapshot mismatch: " + name)
        for row in src.open(encoding="utf-8"):
            fields = row.rstrip().split("\t")
            if len(fields) != 5:
                continue
            _, pos, _, cost, w = fields
            if len(w) < 2:
                continue
            penalty = pos_cost.get(int(pos), 0)
            rating = max(1800, int(cost)) + penalty
            if katakana.fullmatch(w):
                rating += 160 * abs(len(w) - 5)
                words[w] = min(words.get(w, 1e6), rating)
                continue
            if not han.fullmatch(w):
                continue
            if len(w) == 2:
                pairs[w] = min(pairs.get(w, 1e6), rating)
            if penalty < 1200:
                compounds[w] += 1

    for w in compounds:
        chars.update(w)
        occurrences.update(w[i : i + 2] for i in range(len(w) - 1))
    common = {}
    for w in pairs.keys() | occurrences.keys():
        a, b = w
        if a not in labels or b not in labels:
            continue
        ha, hb = chars[a], chars[b]
        n = occurrences[w]
        base = pairs.get(w, 8600)
        src = min(base, 8600 - 880 * math.log(max(1, n)))
        bonus = math.log1p(n) * 330 + 110 * math.log1p(min(ha, hb))
        common[(labels[a] << 13) + labels[b]] = src - bonus
    # The first labels include supplementary-plane kanji.
    end = labels["ぁ"]
    assert all(
        len(c) == 1 and ord(c) >= 0x4E00 for c, code in labels.items() if code < end
    )
    return (
        sorted(words.items(), key=lambda x: (x[1], x[0])),
        sorted(common.items(), key=lambda x: (x[1], x[0])),
        [chars[c] for c, code in labels.items() if code < end],
    )


def vint(arr, v):
    while v >= 128:
        arr.append((v & 127) | 128)
        v >>= 7
    arr.append(v)


def encode(words, pairs, chars, count=36000, han=70000):
    out = bytearray()
    vint(out, len(chars))
    out.extend(min(255, int(27 * math.log1p(c))) for c in chars)
    vint(out, min(han, len(pairs)))
    prev = 0
    for key, rating in sorted(pairs[:han]):
        quality = min(7, max(0, round((7200 - rating) / 720)))
        vint(out, ((key - prev) << 3) + quality)
        prev = key
    prev = ""
    for word, cost in sorted(words[:count]):
        common = 0
        while common < min(len(word) - 3, len(prev)) and word[common] == prev[common]:
            common += 1
        out.append((common << 4) | (len(word) - common))
        out.extend(ord(c) - 0x30A0 for c in word[common:])
        # Three final syllables carry a coarse conversion-cost rank.
        rank = min(7, max(0, round((6600 - cost) / 390)))
        for j in range(3):
            out[-1 - j] |= ((rank >> j) & 1) << 7
        prev = word
    return out


if __name__ == "__main__":
    root = Path.cwd()
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, default=root / "cache/mozc")
    parser.add_argument("--download", action="store_true")
    parser.add_argument("--output", type=Path, default=root / "models/packed/terms.bin")
    parser.add_argument("--count", type=int, default=36000)
    parser.add_argument("--pairs", type=int, default=70000)
    args = parser.parse_args()
    if args.count < 0 or args.pairs < 0:
        parser.error("Negative vocabulary size")
    labels = json.loads(
        (root / "data/KanjiDNN_v4_classes.json").read_text(encoding="utf-8")
    )
    hashes = json.loads((root / "results/mozc_sha256.json").read_text())
    if args.download:
        args.data.mkdir(parents=True, exist_ok=True)
        base = "https://raw.githubusercontent.com/google/mozc/master/src/data/dictionary_oss/"
        for name, digest in hashes.items():
            target = args.data / name
            if target.exists():
                continue
            with urllib.request.urlopen(base + name, timeout=90) as response:
                raw = response.read()
            if hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError("Mozc snapshot mismatch: " + name)
            with target.open("xb") as f:
                f.write(raw)
    data = collect(args.data, hashes, {s: i for i, s in enumerate(labels)})
    out = encode(*data, args.count, args.pairs)
    args.output.write_bytes(out)
    print(len(out), "bytes")
