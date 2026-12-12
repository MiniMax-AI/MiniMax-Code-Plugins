"""The build itself, end to end, on the mini-book.

    python3 -m unittest discover -s tests -t .

Two things are proved here.  The build produces a whole reader from an
empty directory - a title, the counts, a contents list - because a stage
that read back a file an earlier build had left behind would show the
wrong ones.  And the build does not depend on what was in the directory:
the same input built into a clean directory and into a directory seeded
with a deliberately wrong manifest gives byte-identical output.
"""
import filecmp
import json
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import cli
from tests import fixtures


def _build(outdir, pages):
    return cli.main(["--source", "scan", "--pages", pages, "--out", outdir,
                     "--title", "The Mini Book", "--author", "Mini",
                     "--year", "2026", "--isbn", "9780000000000"])


class TestBuild(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.mkdtemp(prefix="book2corpus-build-")
        self.pages = fixtures.mini_scan_pages_jsonl(
            os.path.join(self.work, "pages.jsonl"))

    def tearDown(self):
        shutil.rmtree(self.work, ignore_errors=True)

    def test_a_clean_directory_gives_a_whole_reader(self):
        out = os.path.join(self.work, "corpus")
        self.assertEqual(0, _build(out, self.pages))
        with open(os.path.join(out, "index.html"), encoding="utf-8") as fh:
            html = fh.read()
        self.assertIn("<title>The Mini Book</title>", html)
        self.assertIn("chapters &middot;", html)
        self.assertIn('class="navitem"', html)
        self.assertIn("data-para=", html)

    def test_the_build_does_not_depend_on_what_was_there(self):
        clean = os.path.join(self.work, "clean")
        seeded = os.path.join(self.work, "seeded")
        self.assertEqual(0, _build(clean, self.pages))
        os.makedirs(seeded)
        # a manifest and an outline from another book, left lying about
        with open(os.path.join(seeded, "manifest.json"), "w", encoding="utf-8") as fh:
            json.dump({"book": {"title": "Another Book", "authors": ["Nobody"]},
                       "counts": {"chapters": 99, "paragraphs": 99, "footnotes": 99}},
                      fh)
        with open(os.path.join(seeded, "outline.json"), "w", encoding="utf-8") as fh:
            json.dump({"chapters": [{"number": 1, "title": "Another Book",
                                     "paragraphs": [{"id": "wrong", "text": "wrong"}]}]},
                      fh)
        self.assertEqual(0, _build(seeded, self.pages))
        names = sorted(os.listdir(clean))
        self.assertEqual(names, sorted(os.listdir(seeded)))
        for name in names:
            first = os.path.join(clean, name)
            second = os.path.join(seeded, name)
            if os.path.isdir(first):
                for sub in sorted(os.listdir(first)):
                    self.assertTrue(
                        filecmp.cmp(os.path.join(first, sub),
                                    os.path.join(second, sub), shallow=False),
                        "%s/%s differs between the two builds" % (name, sub))
            else:
                self.assertTrue(filecmp.cmp(first, second, shallow=False),
                                "%s differs between the two builds" % name)


if __name__ == "__main__":
    unittest.main()
