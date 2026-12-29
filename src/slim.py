"""Export smaller browser parameters. No test images, answers or per-glyph rules.

Keep the v0.1.1 early filters, kana heads and ASCII output projection. Fit
DCT coefficient maps for the last four convolutions and refit the dense
layer in the same 64-bit power codebook. The separate KPC step is lossless.
"""

import ctypes as ct
import hashlib
from itertools import islice
import json
from pathlib import Path
import shutil

import numpy as np
import onnx
from onnx import numpy_helper
import torch
from torch.nn import functional as fn

from check_tomoe import obtain, SOURCES
from compact import FILES, pack_lm
from compare import yomogi
from fonts import FONTS
from power import TABLE, decode, encode, vectors
from samples import noto
from web_manifest import describe

OUT = Path("cache/slim")
SOURCE = Path("models/compact")
FONT = Path("/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc")
FONT_HASH = "1505ee3b9c0890fae6302ee0e9c6fd74d690f4a55a6ace1d9944f3f6352d622d"
# Row-major frequency order. A zero eliminates the whole coefficient map.
BANDS = {
    "features.3.0": (4, 3, 2, 3, 2, 1, 2, 1, 0),
    "features.3.3": (4, 3, 1, 3, 1, 0, 1, 0, 0),
    "features.4.0": (4, 3, 1, 3, 1, 0, 1, 0, 0),
    "features.4.3": (3, 2, 1, 2, 1, 0, 1, 0, 0),
}
BASIS = np.array([[1, 1, 1], [1, 0, -1], [1, -2, 1]], "f")
BASIS /= np.sqrt(np.array([3, 2, 6], "f"))[:, None]
DCT = np.kron(BASIS, BASIS)
EARLY = [f"features.{i}.{j}" for i in range(3) for j in (0, 3)]


def calibration_images():
    """Use 105 unlabelled images from each of four calibration typefaces."""
    labels = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text("utf-8"))
    if hashlib.sha256(FONT.read_bytes()).hexdigest() != FONT_HASH:
        raise ValueError("Check the Noto Serif CJK Bold font revision")
    streams = [noto(FONT, labels)]
    for name in ("HinaMincho", "ZenKurenaido", "ZenMaruGothic"):
        file = name + "-Regular.ttf"
        SOURCES[file] = (
            f"https://raw.githubusercontent.com/google/fonts/main/ofl/{name.lower()}/{file}",
            FONTS[name],
        )
        streams.append(yomogi(obtain(Path("cache"), file), labels))
    x = np.stack([im for stream in streams for _, _, im in islice(stream, 0, 5000, 48)])
    assert x.shape == (420, 64, 64)
    return x


def beam(target, gains):
    search = ct.CDLL("./cache/beam.so").fit_banks
    ptr = np.ctypeslib.ndpointer(dtype=np.float32, flags="C_CONTIGUOUS")
    search.argtypes = [ptr, ptr, ptr, ct.c_int, ct.c_int, ct.c_void_p]
    search.restype = ct.c_int
    assert TABLE.shape == (256, 10) and target.shape[1:] == (10,)
    assert gains.ndim == 1 and np.isfinite(gains).all() and np.isfinite(target).all()
    codes = np.empty((len(gains), len(target)), dtype="u1")
    if search(TABLE, target, gains, len(target), len(gains), codes.ctypes.data):
        raise ValueError("Invalid power bank dimensions")
    return codes


def refit(model, name, weight, bands=BANDS):
    """Store coefficient seeds. Return decoded tensor and the scales to calibrate."""
    key = name + ".weight"
    if name == "classifier.0":
        gains = model[key + ".gain"][:3]
        target, scale = vectors(weight, key)
        seeds = beam(target, gains)
        model[key + ".seed"] = seeds
        model[key + ".gain"] = gains
        model[key + ".scale"] = scale
        return decode(seeds, gains, scale, weight.shape, key), [key + ".scale"]

    for suffix in (".seed", ".gain", ".scale"):
        del model[key + suffix]
    shape = weight.shape[:2]
    maps = (weight.reshape(-1, 9) @ DCT.T).reshape(*shape, 9)
    restored = np.zeros_like(maps)
    scales = []
    for band, depth in enumerate(bands[name]):
        if not depth:
            continue
        value = maps[:, :, band]
        _, gains, _ = encode(value.copy(), key, depth)
        target, scale = vectors(value, key)
        seeds = beam(target, gains)
        prefix = "b" + name.removeprefix("features.").replace(".", "") + "_" + str(band)
        model[prefix + "q"], model[prefix + "g"], model[prefix + "s"] = seeds, gains, scale
        scales.append(prefix + "s")
        restored[:, :, band] = decode(seeds, gains, scale, shape, key)
    return (restored.reshape(-1, 9) @ DCT).reshape(weight.shape), scales


def early(images, model, layers=EARLY):
    features = []
    for chunk in np.array_split(images, (len(images) + 63) // 64):
        h = torch.from_numpy(chunk[:, None]).float().div(255).contiguous(
            memory_format=torch.channels_last
        )
        for j, name in enumerate(layers):
            h = fn.conv2d(h, model[name + ".weight"], model[name + ".bias"], padding=1).relu()
            if j % 2:
                h = fn.max_pool2d(h, 2)
        features.append(h)
    return torch.cat(features)


def forward(x, w, bias):
    if w.ndim == 2:
        return fn.linear(x.mean((2, 3)), w, bias)
    return fn.conv2d(x, w, bias, padding=1)


def moments(h):
    return torch.std_mean(h, dim=tuple(i for i in range(h.ndim) if i != 1))


@torch.no_grad()
def backbone(bands=BANDS, layers=EARLY, feature_graph=None):
    original = onnx.load(obtain(Path("data"), "v4.onnx"))
    ref = {t.name: torch.from_numpy(numpy_helper.to_array(t).copy())
           for t in original.graph.initializer if t.name.endswith((".weight", ".bias"))}
    with np.load(SOURCE / "power_ascii.npz") as src:
        model = dict(src)
    graph = onnx.load_from_string(model.pop("graph").tobytes())
    for t in graph.graph.initializer:
        if t.name.endswith(".bias"):
            model[t.name] = numpy_helper.to_array(t).copy()

    fixed = {}
    for name in layers:
        key = name + ".weight"
        fixed[key] = torch.from_numpy(decode(
            model[key + ".seed"], model[key + ".gain"], model[key + ".scale"],
            tuple(ref[key].shape), key,
        ))
        fixed[name + ".bias"] = torch.from_numpy(model[name + ".bias"])

    x = calibration_images()
    teacher, reduced = early(x, ref, layers), early(x, fixed, layers)
    for name in (*bands, "classifier.0"):
        weight, bias = ref[name + ".weight"], name + ".bias"
        tensor, scales = refit(model, name, weight.numpy(), bands)
        a = forward(teacher, weight, ref[bias])
        b = forward(reduced, torch.from_numpy(tensor), torch.from_numpy(model[bias]))
        # Match each output channel before ReLU. Fold the affine correction
        # into existing scales and biases, with no extra parameter at runtime.
        std, mean = moments(a)
        s, m = moments(b)
        ratio = std / s.clamp_min(0.001)
        offset = mean - m * ratio
        for key in scales:
            model[key] *= ratio.numpy()
        model[bias] = (torch.from_numpy(model[bias]) * ratio + offset).numpy()
        shape = (1, -1) + (1,) * (b.ndim - 2)
        teacher = a.relu()
        reduced = (b * ratio.reshape(shape) + offset.reshape(shape)).relu()
        if feature_graph is not None:
            # Use the calibrated network to refit the ASCII readout.
            fixed[name + ".weight"] = torch.from_numpy(tensor) * ratio.reshape(shape[1:] + (1,))
            fixed[bias] = torch.from_numpy(model[bias])
        if name in ("features.2.3", "features.3.3"):
            teacher, reduced = fn.max_pool2d(teacher, 2), fn.max_pool2d(reduced, 2)
    if feature_graph is not None:
        for t in graph.graph.initializer:
            if t.name in fixed:
                t.CopyFrom(numpy_helper.from_array(fixed[t.name].numpy(), t.name))
        feature_graph.CopyFrom(graph)
    return model


def main():
    torch.set_num_threads(3)
    OUT.mkdir(exist_ok=True, parents=True)
    np.savez(OUT / "power_ascii.npz", **backbone())
    for name in ("fold5", "hi_5"):
        shutil.copyfile(SOURCE / (name + ".npz"), OUT / (name + ".npz"))
    for name in ("cloze", "long"):
        with np.load(SOURCE / (name + ".npz")) as src:
            model = dict(src)
        for layer, depth in (("e", 2), ("0", 3), ("4", 3)):
            for suffix in ("q", "g"):
                model[layer + suffix] = model[layer + suffix][:depth]
        np.savez(OUT / (name + ".npz"), **model)
    with np.load("models/language.npz") as src:
        np.savez(OUT / "language.npz", **pack_lm(dict(src), 8))
    manifest = {name: describe(name, OUT) for name in FILES}
    (OUT / "manifest.json").write_text(json.dumps(manifest))


if __name__ == "__main__":
    main()
