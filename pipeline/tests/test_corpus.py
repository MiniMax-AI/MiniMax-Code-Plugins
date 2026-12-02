"""A shipped corpus, checked against what it says about itself.

    BOOK2CORPUS_TEST_CORPORA=~/Documents/GitHub/textbooks/Stockard-2020:~/Documents/GitHub/textbooks/McDermott-2001 \
        python3 -m unittest discover -s tests -t .

The expectations are the corpus's own committed numbers: if a rebuild
changes one, the change is either a regression or an improvement, and this
says so instead of letting it pass.
"""
import json
import os
import re
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

CORPORA = [p for p in os.environ.get("BOOK2CORPUS_TEST_CORPORA", "").split(os.pathsep) if p]
LINK_RE = re.compile(r'href="#([^"]+)"')


def _records(corpus_dir):
    out = []
    with open(os.path.join(corpus_dir, "paragraphs.jsonl"), encoding="utf-8") as fh:
        for line in fh:
            out.append(json.loads(line))
    return out


@unittest.skipUnless(CORPORA, "set BOOK2CORPUS_TEST_CORPORA to the corpora to check")
class TestCorpus(unittest.TestCase):
    def test_the_expectations_still_hold(self):
        for corpus_dir in CORPORA:
            with self.subTest(corpus=corpus_dir):
                path = os.path.join(corpus_dir, "expectations.json")
                self.assertTrue(os.path.exists(path), "no expectations in %s" % corpus_dir)
                with open(path, encoding="utf-8") as fh:
                    expected = json.load(fh)
                with open(os.path.join(corpus_dir, "manifest.json"), encoding="utf-8") as fh:
                    manifest = json.load(fh)
                got = manifest.get("expectations")
                self.assertIsNotNone(got, "the manifest carries no expectations")
                self.assertEqual(expected["counts"], got["counts"],
                                 "the counts moved: look at expectations.proposed.json")
                self.assertEqual(expected["gates"], got["gates"],
                                 "a gate moved: look at expectations.proposed.json")
                self.assertEqual(expected["suspects"], got["suspects"],
                                 "the suspects moved: look at expectations.proposed.json")

    def test_the_citation_probes_resolve(self):
        for corpus_dir in CORPORA:
            path = os.path.join(corpus_dir, "probes.json")
            self.assertTrue(os.path.exists(path), "no probes in %s" % corpus_dir)
            with open(path, encoding="utf-8") as fh:
                probes = json.load(fh)["probes"]
            records = {r["id"]: r for r in _records(corpus_dir)}
            for probe in probes:
                with self.subTest(corpus=corpus_dir, cite=probe["cite"]):
                    self.assertIn(probe["cite"], records,
                                  "the cited paragraph is not in the corpus")
                    self.assertIn(probe["contains"], records[probe["cite"]]["text"],
                                  "the cited paragraph does not hold the cited text")

    def test_every_link_in_the_reader_resolves(self):
        for corpus_dir in CORPORA:
            with self.subTest(corpus=corpus_dir):
                path = os.path.join(corpus_dir, "index.html")
                self.assertTrue(os.path.exists(path))
                with open(path, encoding="utf-8") as fh:
                    html = fh.read()
                ids = set(re.findall(r'id="([^"]+)"', html))
                targets = set(LINK_RE.findall(html))
                missing = sorted(t for t in targets if t not in ids)
                self.assertEqual([], missing[:10],
                                 "the reader links to ids that are not there")

    def test_every_file_the_manifest_lists_is_there(self):
        for corpus_dir in CORPORA:
            with self.subTest(corpus=corpus_dir):
                with open(os.path.join(corpus_dir, "manifest.json"), encoding="utf-8") as fh:
                    manifest = json.load(fh)
                for entry in manifest.get("files", []):
                    self.assertTrue(os.path.exists(os.path.join(corpus_dir, entry["name"])),
                                    "the manifest lists a file that is not there: %s"
                                    % entry["name"])

    def test_the_ids_are_unique_and_the_aliases_resolve(self):
        for corpus_dir in CORPORA:
            with self.subTest(corpus=corpus_dir):
                records = _records(corpus_dir)
                ids = [r["id"] for r in records]
                self.assertEqual(len(ids), len(set(ids)), "two records share an id")
                known = set(ids)
                aliases = []
                for record in records:
                    for alias in record.get("aliases", []):
                        self.assertNotIn(alias, known,
                                         "an alias collides with a real id")
                        aliases.append(alias)
                self.assertEqual(len(aliases), len(set(aliases)),
                                 "two paragraphs claim the same old id")


if __name__ == "__main__":
    unittest.main()
