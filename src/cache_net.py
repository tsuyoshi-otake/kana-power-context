from pathlib import Path
import sys, time, numpy as np, onnx, onnxruntime as ort
from onnx import numpy_helper
from check_tomoe import logits


def split(m):
    # Keep only the feature extractor, no output projection.
    assert m.graph.node[-1].input[0] == "relu_10"
    del m.graph.node[-1]
    for n in list(m.graph.initializer):
        if n.name in ["classifier.4.weight", "classifier.4.bias"]:
            m.graph.initializer.remove(n)
    out = m.graph.output[0]
    out.name = "relu_10"
    out.type.tensor_type.shape.dim[1].dim_value = 768
    onnx.checker.check_model(m)
    return m


def make_session(m, n=6):
    options = ort.SessionOptions()
    options.intra_op_num_threads = n
    return ort.InferenceSession(
        m.SerializeToString(), sess_options=options, providers=["CPUExecutionProvider"]
    )


def cache(s, prefix="orig", files=None):
    for name in files or ["tomoe", "hiragana", "katakana", "yomogi", "noto", "reject"]:
        p = Path("cache/" + name + ".npz")
        if not p.is_file():
            continue
        tick = time.perf_counter()
        a = logits(s, np.load(p)["x"])
        print(
            prefix,
            name,
            a.shape,
            "mean",
            a.mean(),
            "max",
            a.max(),
            time.perf_counter() - tick,
            flush=True,
        )
        np.save("cache/" + prefix + "_" + name + ".npy", a)


if __name__ == "__main__":
    cache(make_session(split(onnx.load("data/v4.onnx")), 5))
