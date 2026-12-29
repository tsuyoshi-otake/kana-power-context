import unittest
from itertools import product

from diagnose import upper_bound
from prepare import reference
from rapidfuzz.distance.Levenshtein import distance

from score import assess, normalize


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
