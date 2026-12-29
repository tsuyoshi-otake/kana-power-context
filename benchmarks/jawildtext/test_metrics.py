import unittest
from itertools import product

from diagnose import upper_bound
from prepare import reference
from rapidfuzz.distance.Levenshtein import distance

from score import assess, normalize
from positions import shape
from line_boxes import envelope, iou, matches


def box(x, y, w, h, text):
    return {"text": text, "polygon": [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]}


class Checks(unittest.TestCase):
    def test_normalization(self):
        self.assertEqual(normalize("Ａ　 a\r\nカ\u3099　\\n0"), "Aa\nガ\n0")
        self.assertEqual(normalize(r"\nu\neq\notin\n空"), "\\nu\\neq\\notin\n空")
        self.assertEqual(normalize(r"\new"), "\new")
        self.assertEqual(normalize("A \t\n\nB"), "A\n\nB")

    def test_order(self):
        self.assertEqual(
            reference([box(1, 1, 2, 9, "左"), box(8, 5, 2, 9, "右")]), (True, "右\n左")
        )
        self.assertEqual(
            reference([box(0, 8, 10, 1, "下"), box(5, 0, 9, 1, "上")]),
            (False, "上\n下"),
        )
        self.assertEqual(
            reference([box(5, 2, 9, 1, "Ａ"), box(0, 2, 4, 1, "左")]), (False, "左\nＡ")
        )

    def test_clip_before_mean(self):
        ref = {"text": "AB", "vertical": False}
        self.assertEqual(assess({"text": "ab"}, ref)["score"], 0)
        self.assertEqual(assess({"text": "A b"}, ref)["score"], 0.5)
        self.assertEqual(assess({"text": "ABCDXYZ"}, ref)["score"], 0)
        self.assertEqual(assess({"text": ""}, ref)["score"], 0)

    def test_lines_one_to_one(self):
        box = dict(x=0, y=1, width=2, height=3)
        self.assertEqual(envelope([box, dict(box, x=5, y=0)]), (0, 0, 7, 4))
        left, right, middle = (0, 0, 4, 3), (2, 0, 6, 3), (1, 0, 5, 3)
        self.assertEqual(iou(left, middle), 0.6)
        self.assertEqual(matches([left, left], [left], 0.5), 1)
        self.assertEqual(matches([middle, left], [left, right], 0.5), 2)
        self.assertEqual(matches([middle, left], [left, right], 0.75), 1)
        self.assertEqual(matches([], [left], 0.5), 0)

    def test_fixed_counts_against_enumeration(self):
        for slots in ["", "あ", "あい", "あい\nう", "あ\nいう", "い\nう\nあ"]:
            choices = ["\n" if c == "\n" else "AB" for c in slots]
            for truth in ["", "B", "AABB", "A\nAB", "AB\nA", "B\nB\nA"]:
                self.assertEqual(
                    distance(shape(slots), shape(truth)),
                    min(distance(truth, "".join(item)) for item in product(*choices)),
                )

    def test_candidate_oracle_against_enumeration(self):
        pred = {"candidates": [[["白", "自"], ["空", "雲", "雪"]], [["力", "カ"]]]}
        opts = [*pred["candidates"][0], ["\n"], *pred["candidates"][1]]
        for truth in ["", "白い雲", "自空\n力", "白\n雲\nカ", "雪\n"]:
            self.assertEqual(
                upper_bound(pred, truth),
                min(distance(truth, "".join(p)) for p in product(*opts)),
            )


if __name__ == "__main__":
    unittest.main()
