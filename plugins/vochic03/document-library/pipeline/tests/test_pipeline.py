"""The pipeline, end to end, on two books small enough to read.

    python3 -m unittest discover -s tests -t .

The mini-books exercise the seams the production corpora cannot: a scanned
page layer and a born-digital page layer, built without a PDF and without a
book.  What they prove is that the rules still find the paragraphs, the
notes and the ids they should.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import ids, qa
from book2corpus.book import Book
from book2corpus.digital import DigitalBook
from tests import fixtures

WORDS = set("""the of and a to in is that it for as was with be by on not he i this
are or his from at which but have an they one had word book paragraph mini
chapter note first second third page index scan notes prose full stop written
long enough look like end with text this paragraph of the mini book continues
printer set that way because too little while runs on also and it does line
stop""".split())


class TestMiniScan(unittest.TestCase):
    def setUp(self):
        self.book = Book(fixtures.mini_scan_pages()).run()
        ids.IdAssigner(native=True).assign(self.book.paragraphs, self.book.footnotes)
        self.book.link_footnotes()

    def test_it_finds_the_chapters_and_the_paragraphs(self):
        self.assertEqual(2, len(self.book.chapters))
        markers = [p.native_marker for p in self.book.paragraphs if p.kind == "body"]
        self.assertIn("1.1", markers)
        self.assertIn("2.1", markers)

    def test_the_notes_are_at_the_foot_of_the_page(self):
        self.assertEqual("foot_of_page", self.book.note_layout)
        self.assertTrue(self.book.footnotes)
        for note in self.book.footnotes:
            owner = [p for p in self.book.paragraphs if note in p.footnote_ids]
            self.assertTrue(owner, "a note belongs to no paragraph")
            para = owner[0]
            self.assertLessEqual(abs(note["leaf"] - para.leaf_start), 1)

    def test_the_gates_pass(self):
        gates, failed = qa.run_all(self.book, words=WORDS)
        self.assertEqual([], failed, [g.as_dict() for g in gates if g.status == "fail"])

    def test_the_ids_are_the_book_s_own_numbers(self):
        body = [p for p in self.book.paragraphs if p.kind == "body"]
        for para in body:
            if para.native_marker:
                self.assertEqual(para.native_marker, para.id)


class TestMiniDigital(unittest.TestCase):
    def setUp(self):
        self.book = DigitalBook(fixtures.mini_digital_pages()).run()
        ids.IdAssigner(native=False, synthetic=True).assign(
            self.book.paragraphs, self.book.footnotes)
        self.book.link_footnotes()

    def test_it_finds_the_chapter_and_the_paragraphs(self):
        self.assertEqual(1, len(self.book.chapters))
        body = [p for p in self.book.paragraphs if p.kind == "body"]
        self.assertTrue(body)

    def test_the_notes_are_at_the_end_of_the_chapter(self):
        self.assertEqual("end_of_chapter", self.book.note_layout)
        self.assertTrue(self.book.footnotes)
        for note in self.book.footnotes:
            owner = [p for p in self.book.paragraphs if note in p.footnote_ids]
            self.assertTrue(owner, "a note belongs to no paragraph")

    def test_the_ids_are_anchored_to_the_text(self):
        body = [p for p in self.book.paragraphs if p.kind == "body"]
        for para in body:
            self.assertTrue(para.id.startswith("c"))
            self.assertTrue(para.aliases, "the old ordinal id is kept as an alias")

    def test_the_gates_pass(self):
        gates, failed = qa.run_all(self.book, words=WORDS)
        self.assertEqual([], failed, [g.as_dict() for g in gates if g.status == "fail"])


if __name__ == "__main__":
    unittest.main()
