import os
import sys
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

import make_index  # noqa: E402


class LineOccurrenceTest(unittest.TestCase):
    def test_a_name_spread_over_a_line_is_found(self):
        text = "Contents" + chr(10) + "Chapter 3   Activation–synthesis theory .... 45" + chr(10)
        line = make_index.line_occurrence(text, "activation–synthesis theory")
        self.assertIn("Activation", line)
        self.assertIn("45", line)

    def test_a_name_the_book_does_not_carry_is_not_found(self):
        self.assertEqual(make_index.line_occurrence("nothing here", "memory"), "")

    def test_the_evidence_carries_the_line_for_a_name_the_scan_misses(self):
        rows = [{"canonical": "activation synthesi theory",
                 "label": "activation–synthesis theory", "kind": "named",
                 "scope": "contents",
                 "term_id": "B:activation synthesi theory"}]
        text = "Chapter 1" + chr(10) + "Activation–synthesis theory .... 45"
        found, wide, routes = make_index.evidence(text, rows)
        key = "B:activation synthesi theory"
        self.assertIn(key, found)
        self.assertIn("Activation", found[key])


if __name__ == "__main__":
    unittest.main()