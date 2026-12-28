"""Index NPZ members in place so the demo can reuse the original model files."""

import hashlib
import io
import json
import struct
import zipfile
from pathlib import Path

import numpy as np
import onnx


def describe(name):
    raw = Path("models", name + ".npz").read_bytes()
    arrays = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        for member in z.infolist():
            file_name, extra = struct.unpack_from("<HH", raw, member.header_offset + 26)
            offset = member.header_offset + 30 + file_name + extra
            with io.BytesIO(z.read(member)) as f:
                assert np.lib.format.read_magic(f) == (1, 0)
                shape, fortran, dtype = np.lib.format.read_array_header_1_0(f)
                assert not fortran and dtype.str in ("|u1", "<f4", "<i8")
                assert member.compress_type in (0, 8)
                key = member.filename.removesuffix(".npy")
                if key == "graph":
                    assert member.compress_type == 0
                    graph_start = offset + f.tell()
                    graph = f.read()
                    for t in onnx.load_from_string(graph).graph.initializer:
                        if t.name.endswith(".bias"):
                            assert t.raw_data and graph.count(t.raw_data) == 1
                            arrays[t.name] = [
                                graph_start + graph.index(t.raw_data),
                                len(t.raw_data),
                                0,
                                "<f4",
                            ]
                else:
                    if member.compress_type:
                        arrays[key] = [offset, member.compress_size, f.tell(), dtype.str]
                    else:
                        arrays[key] = [offset + f.tell(), member.file_size - f.tell(), 0, dtype.str]
    return {"sha256": hashlib.sha256(raw).hexdigest(), "arrays": arrays}


if __name__ == "__main__":
    files = ["power_ascii", "fold5", "hi_5", "language", "cloze", "long"]
    out = {name: describe(name) for name in files}
    Path("web/manifest.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
