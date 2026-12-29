import json
import os
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

import apply_admission  # noqa: E402
from book2corpus import admission  # noqa: E402


class CanonicalOnApplyTest(unittest.TestCase):
    """The canonical the admission stage writes.

    The stage decides which names the corpus keeps.  The canonical of a
    kept name is the name under the rules of today: a plural is filed
    under its singular.  A stage that keeps the old canonical leaves the
    corpus with a name the rules have already moved.
    """

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="b2c-canonical-")
        self.corpus = self.root
        folder = os.path.join(self.corpus, "index", "admission")
        os.makedirs(os.path.join(folder, "admitted"))
        os.makedirs(os.path.join(folder, "decisions"))
        os.makedirs(os.path.join(self.corpus, "index", "terms"))
        replay = {"unique_names": 3, "tiers": {"admit": 3},
                  "per_book": {"B": {"names": 3}},
                  "gold_terms": 0, "gold_admitted_by_the_new_rules": 0,
                  "gold_held_for_a_person": 0,
                  "gold_rejected_by_the_new_rules": 0}
        self.write(os.path.join(folder, "replay.json"), [replay])
        self.write(os.path.join(folder, "admitted", "B.jsonl"),
                   [{"term": "analysis"}, {"term": "analyses"},
                    {"term": "bias"}])
        self.write(os.path.join(folder, "decisions", "B.jsonl"),
                   [{"label": "analysis", "verdict": admission.ADMIT},
                    {"label": "analyses", "verdict": admission.ADMIT},
                    {"label": "bias", "verdict": admission.ADMIT}])
        self.write(os.path.join(self.corpus, "index", "terms", "B.jsonl"),
                   [{"canonical": "analysi", "definition": None,
                     "kind": "named", "label": "analysis",
                     "scope": "Chapter 1", "term_id": "B:analysi"},
                    {"canonical": "analysi", "definition": None,
                     "kind": "named", "label": "analyses",
                     "scope": "Chapter 1", "term_id": "B:analysi"},
                    {"canonical": "bia", "definition": None,
                     "kind": "named", "label": "bias",
                     "scope": "Chapter 1", "term_id": "B:bia"}])

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def write(self, path, rows):
        with open(path, "w", encoding="utf-8") as fh:
            for row in rows:
                fh.write(json.dumps(row, sort_keys=True) + chr(10))

    def terms(self):
        path = os.path.join(self.corpus, "index", "terms", "B.jsonl")
        rows = []
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    rows.append(json.loads(line))
        return dict((row.get("label"), row) for row in rows)

    def test_a_plural_is_filed_under_its_singular(self):
        code = apply_admission.main(["--corpus-root", self.corpus])
        self.assertEqual(code, 0)
        terms = self.terms()
        self.assertEqual(terms["analysis"].get("canonical"), "analysis")
        self.assertEqual(terms["analyses"].get("canonical"), "analysis")
        self.assertEqual(terms["analysis"].get("term_id"), "B:analysis")
        self.assertEqual(terms["analyses"].get("term_id"), "B:analysis")

    def test_a_word_that_ends_in_s_is_left_alone(self):
        apply_admission.main(["--corpus-root", self.corpus])
        terms = self.terms()
        self.assertEqual(terms["bias"].get("canonical"), "bias")
        self.assertEqual(terms["bias"].get("term_id"), "B:bias")

    def test_the_names_the_rules_refuse_are_still_refused(self):
        self.write(os.path.join(self.corpus, "index", "admission",
                                  "admitted", "B.jsonl"),
                   [{"term": "analyses"}, {"term": "bias"}])
        self.write(os.path.join(self.corpus, "index", "admission",
                                  "decisions", "B.jsonl"),
                   [{"label": "analysis", "verdict": admission.REJECT},
                    {"label": "analyses", "verdict": admission.ADMIT},
                    {"label": "bias", "verdict": admission.ADMIT}])
        apply_admission.main(["--corpus-root", self.corpus])
        terms = self.terms()
        self.assertNotIn("analysis", terms)
        self.assertIn("analyses", terms)


if __name__ == "__main__":
    unittest.main()