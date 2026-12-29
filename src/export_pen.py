"""One compact model per group. No training transcripts or image features in the package."""

import hashlib
import json
import struct
from pathlib import Path

WORK = Path("cache/jw/joint11")
OUT = WORK / "bundle"


def pack(fold):
    delta = Path(f"cache/hand-ctc/adapt-{fold}.bin").read_bytes()
    counts = (WORK / f"counts{fold}/test.bin").read_bytes()
    rank = (WORK / f"rank2-{fold}.bin").read_bytes()
    data = (
        struct.pack("<4sII", b"JPL1", len(delta), len(counts)) + delta + counts + rank
    )
    (OUT / f"w{fold}.bin").write_bytes(data)
    return hashlib.sha256(data).hexdigest()


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    pins = [pack(f) for f in range(5)]
    (OUT / "manifest.json").write_text(json.dumps(pins, indent=2) + "\n")
    print(pins)
