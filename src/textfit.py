"""Compact trigram model for joint decoding. The original corpus is never needed during inference."""

from dataset import labels, SOURCE, SOURCES, obtain
from power import TABLE, nearest
import unicodedata, hashlib, bz2, json, numpy as np
from pathlib import Path

PUNCT = "。、！？「」『』（）：； ・〜…"
chars = labels + list(PUNCT) + ["UNK", "START", "END"]
mapping = {c: i for i, c in enumerate(chars)}
V = len(chars)
G = (V + 9) // 10
UNK, START, END = range(V - 3, V)
EMPTY = V


def codes(s):
    return np.array([mapping.get(c, UNK) for c in s], dtype=np.int64)


def corpus():
    name = "jpn_sentences_detailed.tsv.bz2"
    digest = "0311de1f82865fc26616bc440c66e2a186f012491eb5eafc6e70ee004b5f5986"
    path = SOURCE / name
    SOURCES[name] = ("https://downloads.tatoeba.org/exports/per_language/jpn/" + name, digest)
    if not path.exists():
        obtain(SOURCE, name)
    print("snapshot", hashlib.sha256(path.read_bytes()).hexdigest(), flush=True)
    seen = set()
    parts = [[], [], []]
    authors = set()
    with bz2.open(path, "rt", encoding="utf-8") as f:
        for row in f:
            ident, _, s, author, *_ = row.rstrip("\n").split("\t")
            s = unicodedata.normalize("NFC", s).strip()
            if len(s) < 3 or s in seen:
                continue
            seen.add(s)
            # Hash normalized surface form. All copies of a sentence belong to one partition.
            h = int(hashlib.sha256(s.encode()).hexdigest()[:12], 16) % 100
            part = 0 if h < 80 else 1 if h < 85 else 2
            parts[part].append((int(ident), s))
            if author and author != "\\N":
                authors.add(author)
    Path("data/TATOEBA-AUTHORS.txt").write_text(
        "Japanese sentences from Tatoeba.org (CC BY 2.0 FR)\nhttps://tatoeba.org/en/downloads\nhttps://creativecommons.org/licenses/by/2.0/fr/\nSource contributors for statistics and evaluation windows follow.\n"
        + "\n".join(sorted(authors))
        + "\n"
    )
    for tag, rows in zip(["valid", "test"], parts[1:]):
        Path(f"cache/text_{tag}.json").write_text(json.dumps(rows, ensure_ascii=False))
    print("split", [len(t) for t in parts], flush=True)
    return parts


def stack(rows):
    out = np.array(
        [START, START] + [mapping.get(c, UNK) for _, s in rows for c in s + "\x01\x02\x02"],
        np.int64,
    )
    return out


def gram_counts(rows):
    # A prefix of length two, one, or zero selects a sparse set of output groups.
    convert = {**mapping, "\x01": END, "\x02": START}
    text = np.array(
        [START, START] + [convert.get(c, UNK) for _, s in rows for c in s + "\x01\x02\x02"],
        np.int64,
    )
    a, b, c = text[:-2], text[1:-1], text[2:]
    parts = []
    for order, key, minimum in [
        (1, (EMPTY * V + EMPTY) * V + c, 1),
        (2, (EMPTY * V + b) * V + c, 1),
        (3, (a * V + b) * V + c, 2),
    ]:
        vals, count = np.unique(key[c != START], return_counts=True)
        keep = count >= minimum
        vals, count = vals[keep], count[keep]
        print(order, len(vals), flush=True)
        parts.append((vals, count))
    k = np.concatenate([v[0] for v in parts])
    cnt = np.concatenate([v[1] for v in parts])
    block, ix = np.unique((k // V) * G + (k % V) // 10, return_inverse=True)
    target = np.zeros((len(block), 10), np.float32)
    target[ix, (k % V) % 10] = cnt
    return block, target


def to_codes(counts):
    # Fit log1p(count) in groups of ten characters. Only the shared magnitude and
    # the 8 selected integer seeds are saved for each occupied group.
    amplitude = np.rint(np.log2(1 + counts.max(1)) * 12).astype("u1")
    value = np.log1p(counts) / ((amplitude.astype("f") / 12 * np.log(2.0)).astype("f")[:, None])
    residual = value.copy()
    qs = []
    gains = []
    for i in range(8):
        s = residual[:: max(1, len(residual) // 12000)]
        g = np.sqrt(np.mean(s * s)) * np.float32(1.30)
        for j in range(4):
            v = TABLE[nearest(s, g)]
            g = np.float32((v * s).sum() / (v * v).sum())
        q = nearest(residual, g)
        v = TABLE[q]
        g = np.float32((v * residual).sum() / (v * v).sum())
        residual -= v * g
        qs.append(q)
        gains.append(g)
        print("fit", i, g, np.sqrt((residual**2).mean()), flush=True)
    return amplitude, np.stack(qs, axis=1), np.array(gains)


if __name__ == "__main__":
    parts = corpus()
    block, c = gram_counts(parts[0])
    amp, q, g = to_codes(c)
    np.savez_compressed("models/language.npz", block=block, amp=amp, q=q, g=g)
    print("size", Path("models/language.npz").stat().st_size, flush=True)
