"""Small, offline invariants for the real-line experiment and the independent control."""

import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

import numpy as np
from writer_folds import split
from yomi_run import order, ordered

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))

import train_pen_paths as training
from pen_words import tables


def word(x, y, w, h, text):
    return SimpleNamespace(
        points=[(x, y), (x + w, y), (x + w, y + h), (x, y + h)], content=text
    )


class Control(unittest.TestCase):
    def test_disjoint_by_writer_and_similar_text(self):
        refs = [
            {"writer": i, "text": t}
            for i, t in [
                (1, "宇宙と科学の進歩"),
                (1, "家で本を読む"),
                (2, "宇宙と科学の進展"),
                (3, "東京に行く"),
                (4, "青い空"),
                (5, "買い物"),
                (6, "四季"),
            ]
        ]
        groups = split(refs)
        self.assertTrue(any(all(k in g for k in (0, 1, 2)) for g in groups))
        self.assertEqual(
            sorted(idx for group in groups for idx in group), list(range(len(refs)))
        )
        self.assertTrue(all(groups))

    def test_counts_exclude_both_heldout_and_own_writer(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            refs = [
                {"writer": w, "text": t}
                for w, t in [
                    (0, "映画"),
                    (0, "映画"),
                    (1, "読書"),
                    (2, "読書"),
                    (3, "山道"),
                    (3, "山道"),
                ]
            ]
            tables(root, refs, 0, {4, 5})
            clean = (root / "counts0/test.bin").read_bytes()
            for i in (4, 5):
                refs[i]["text"] = "湖畔"
            tables(root, refs, 0, {4, 5})
            self.assertEqual(clean, (root / "counts0/test.bin").read_bytes())
            self.assertEqual(len(clean), 30)
            self.assertEqual(len((root / "counts0/0.bin").read_bytes()), 15)

    def test_order_uses_only_predicted_regions(self):
        self.assertEqual(sorted(order()), list(range(1065)))
        self.assertEqual(ordered([]), {"text": "", "vertical": False})
        self.assertEqual(
            ordered([word(10, 54, 85, 10, "下"), word(0, 5, 80, 10, "上")]),
            {"text": "上\n下", "vertical": False},
        )
        self.assertEqual(
            ordered([word(0, 0, 8, 90, "左"), word(40, 0, 9, 65, "右")]),
            {"text": "右\n左", "vertical": True},
        )


class Graph(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        old = training.WORK
        with TemporaryDirectory() as tmp:
            training.WORK = Path(tmp)
            try:
                subprocess.run(
                    [
                        "g++",
                        "-std=c++17",
                        "-shared",
                        "-fPIC",
                        str(ROOT / "src/pen_paths.cpp"),
                        "-o",
                        str(training.WORK / "pen_paths.so"),
                    ],
                    check=True,
                )
                cls.lib = training.library()
            finally:
                training.WORK = old

    def setUp(self):
        self.edges = np.array(
            [
                [0, 1, ord("木"), 1],
                [0, 2, ord("林"), 2],
                [1, 2, ord("木"), 1],
                [2, 3, 0, 1],
            ],
            dtype="<u2",
        )
        self.gold = np.zeros(4, np.float32)

    def test_align_before_boundary_decision(self):
        for s, loss, arcs in [
            ("林", 0, [0, 1, 0, 1]),
            ("木木", 0, [1, 0, 1, 1]),
            ("森林", 1, [0, 1, 0, 1]),
        ]:
            self.gold.fill(0)
            t = np.array(list(map(ord, s)), np.int32)
            d = self.lib.align_line(
                len(self.edges),
                4,
                self.edges.ctypes.data,
                len(s),
                t.ctypes.data,
                self.gold.ctypes.data,
            )
            self.assertEqual(d, loss)
            np.testing.assert_array_equal(self.gold, arcs)

    def test_gradient_matches_exhaustive_log_partition(self):
        self.gold[:] = [1, 0, 1, 1]
        lengths = np.array([len(self.edges)], np.int32)
        z = np.array([1.2, 2.5, -0.1, -3], np.float32)
        grad = np.zeros_like(z)
        loss = self.lib.path_gradient(
            1, *(a.ctypes.data for a in (lengths, self.edges, z, self.gold, grad))
        )
        split, merge = z[0] + z[2], z[1]
        self.assertAlmostEqual(loss, np.logaddexp(split, merge) - split, places=5)
        p = 1 / (1 + np.exp(split - merge))
        np.testing.assert_allclose(grad, [-p, p, -p, 0], atol=1e-6)


if __name__ == "__main__":
    unittest.main()
