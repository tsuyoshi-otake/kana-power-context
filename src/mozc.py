from textfit import *
import re, sys, urllib.request


def read_words():
    d = Path("cache/mozc")
    d.mkdir(exist_ok=True)
    hashes = {}
    words = {}
    pattern = re.compile("[ァ-ヺー]{2,24}")
    for no in range(10):
        name = f"dictionary{no:02}.txt"
        p = d / name
        if not p.exists():
            for branch in ["master", "refs/heads/master"]:
                try:
                    url = (
                        f"https://raw.githubusercontent.com/google/mozc/{branch}/src/data/dictionary_oss/"
                        + name
                    )
                    p.write_bytes(urllib.request.urlopen(url, timeout=90).read())
                    break
                except OSError:
                    continue
        hashes[name] = hashlib.sha256(p.read_bytes()).hexdigest()
        for line in p.open():
            fields = line.rstrip().split("\t")
            if len(fields) != 5:
                continue
            word = fields[-1]
            if not pattern.fullmatch(word):
                continue
            score = int(fields[3])
            if score <= 9400:
                words[word] = min(score, words.get(word, 100000))
    print("katakana words", len(words))
    Path("results/mozc_sha256.json").write_text(json.dumps(hashes, indent=2) + "\n")
    return words


def extra_counts(words):
    # Only within-word transitions, no artificial sentence boundaries.
    seq = np.array([mapping.get(c, UNK) for w in words for c in w + "\x01"], dtype=np.int64)
    a, b, c = seq[:-2], seq[1:-1], seq[2:]
    valid = (b != UNK) & (c != UNK)
    out = []
    for order, key, m in [
        (2, (EMPTY * V + b) * V + c, valid),
        (3, (a * V + b) * V + c, valid & (a != UNK)),
    ]:
        vals, cnt = np.unique(key[m], return_counts=True)
        k = cnt >= 2
        # A dictionary is not a corpus of sentences. Limit repeated affixes.
        out.append((vals[k], np.minimum(35, np.sqrt(cnt[k]) * 1.3)))
    return out


def main():
    words = read_words()
    rows = corpus()[0]
    key, t = gram_counts(rows)
    augment = extra_counts(words)
    other = np.concatenate([a for a, b in augment])
    cnt = np.concatenate([b for a, b in augment])
    ix = (other // V) * G + (other % V) // 10
    block = np.union1d(key, ix)
    target = np.zeros((len(block), 10), np.float32)
    target[np.searchsorted(block, key)] = t
    target[np.searchsorted(block, ix), (other % V) % 10] += cnt
    amp, q, g = to_codes(target)
    np.savez_compressed("models/lex.npz", block=block, amp=amp, q=q, g=g)
    print(len(words), Path("models/lex.npz").stat().st_size)


if __name__ == "__main__":
    main()
