#!/usr/bin/env python3
"""tests/test_read_packets.py - the packets a blind read is given.

A reader that is shown a picture that is not there judges nothing, and the read
over the figures is then scored over forms nobody saw.  The packet builder
therefore resolves the picture to a file that exists, and says so.

The tests here are the ones that matter for that:

  * a picture the corpus keeps is used from the corpus;
  * a picture only the library holds is resolved through the library's
    catalogue, which is where the demoted figures' pictures are;
  * a figure whose picture the figure no longer names is taken from the
    audit's own verdict, which names both;
  * a picture that cannot be resolved is named and the run fails;
  * the packet does not say which figures were questioned and which are the
    controls: a reader that can tell them apart is not blind.
"""
import json
import os
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

import build_read_packets  # noqa: E402


class ThePackets(unittest.TestCase):
    """Every packet points at a picture that exists."""

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="b2c-packets-")
        self.corpus = os.path.join(self.root, "corpus")
        self.library = os.path.join(self.root, "library")
        self.out = os.path.join(self.root, "out")
        os.makedirs(os.path.join(self.corpus, "index", "manifest"))
        os.makedirs(os.path.join(self.corpus, "Book", "figures"))
        os.makedirs(os.path.join(self.library, "Book", "chapters",
                                 "page-0001"))
        with open(os.path.join(self.corpus, "index", "manifest",
                               "figure-demotions.json"), "w",
                  encoding="utf-8") as fh:
            json.dump({"decided": {"Book": {"f-01-0001": "the audit"}},
                       "count": 1, "books": 1}, fh)
        with open(os.path.join(self.corpus, "Book", "figures.json"), "w",
                  encoding="utf-8") as fh:
            json.dump({"book": "Book", "figure_map": [
                {"id": "f-01-0001", "candidates": [], "caption": "none",
                 "description": "a line graph", "tier": "candidate"}],
                "figures": []}, fh)
        with open(os.path.join(self.corpus, "Book", "figure-audit.json"),
                  "w", encoding="utf-8") as fh:
            json.dump({"book": "Book", "tiers": {"numbered": {
                "verdicts": [{"id": "Book-0001", "figure_id": "f-01-0001",
                               "verdict": "mismatch"}]}}}, fh)
        with open(os.path.join(self.library, "agent-index.jsonl"), "w",
                  encoding="utf-8") as fh:
            fh.write(json.dumps({"id": "Book-0001", "book": "Book",
                                 "file": "Book/chapters/page-0001/fig.jpg"})
                     + "\n")
        with open(os.path.join(self.library, "Book", "chapters", "page-0001",
                               "fig.jpg"), "wb") as fh:
            fh.write(b"\xff\xd8\xff\xd9")

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def build(self):
        return build_read_packets.main([
            "--corpus-root", self.corpus, "--library", self.library,
            "--out", self.out, "--batches", "1"])

    def the_packets(self):
        path = os.path.join(self.out, "batch 1 of 1.jsonl")
        with open(path, encoding="utf-8") as fh:
            return [json.loads(line) for line in fh if line.strip()]

    def test_the_picture_is_resolved_and_the_file_is_there(self):
        self.assertEqual(self.build(), 0)
        rows = self.the_packets()
        self.assertEqual(len(rows), 1)
        self.assertTrue(os.path.exists(rows[0]["image"]))
        self.assertEqual(rows[0]["picture"], "Book-0001")

    def test_the_packet_does_not_say_which_figures_were_questioned(self):
        self.build()
        rows = self.the_packets()
        self.assertNotIn("kind", rows[0])
        self.assertNotIn("where", rows[0])
        labels = os.path.join(self.out, "labels.json")
        with open(labels, encoding="utf-8") as fh:
            written = json.load(fh)
        self.assertEqual(written["demotions"], [["Book", "f-01-0001"]])

    def test_a_picture_that_cannot_be_found_is_named_and_fails_the_run(self):
        os.remove(os.path.join(self.library, "Book", "chapters",
                               "page-0001", "fig.jpg"))
        self.assertEqual(self.build(), 2)
        path = os.path.join(self.out, "unresolved.jsonl")
        self.assertTrue(os.path.exists(path))
        with open(path, encoding="utf-8") as fh:
            rows = [json.loads(line) for line in fh if line.strip()]
        self.assertEqual(rows[0]["figure"], "f-01-0001")


if __name__ == "__main__":
    unittest.main()
