"""The digitisation stamp: found by shape, and only the stamp."""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import scrub

STAMP = [
    "Digitized by the Internet Archive",
    "In 2023 with funding from",
    "Kahle/Austin Foundation",
    "httos://archive.org/details/contractlaw0000mcde",
]

BOOK = [
    "Contract Law",
    "For Isabelle and Marie-Helene Chartier",
    "Ireland Butterworth (Ireland) Ltd, 24-26 Upper Ormond Quay, DUBLIN 7",
]


class StampTest(unittest.TestCase):
    def test_the_stamp_is_found(self):
        found = scrub.stamp_lines(STAMP + BOOK)
        self.assertEqual(found, STAMP)

    def test_the_book_is_not_a_stamp(self):
        self.assertEqual(scrub.stamp_lines(BOOK), [])

    def test_a_foundation_in_the_book_is_not_a_stamp(self):
        lines = ["The Ford Foundation gave the author a grant", "Chapter one"]
        self.assertEqual(scrub.stamp_lines(lines), [])

    def test_a_book_digitised_by_its_author_is_not_a_stamp(self):
        lines = ["Digitized by the author", "Chapter one"]
        self.assertEqual(scrub.stamp_lines(lines), [])

    def test_the_stamp_ends_at_the_book_again(self):
        found = scrub.stamp_lines(STAMP)
        self.assertEqual(found, STAMP)

    def test_a_line_with_only_the_collection_is_a_stamp(self):
        lines = ["Internet Archive", "Chapter one"]
        self.assertEqual(scrub.stamp_lines(lines), ["Internet Archive"])


if __name__ == "__main__":
    unittest.main()