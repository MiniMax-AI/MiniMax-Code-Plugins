#!/usr/bin/env python3
"""tests/test_citation_tier.py - the names held back from the link stage.

Written 27 Nov 2026 by MCode, for the citation tier in the admission
module (book2corpus/admission.py) and the labels it is held to.

The tier decides which of the books' own index entries are names rather
than senses: the cases a law book argues about, the judges who decided
them, the authors a psychology book cites.  A name stays in the book's
own index and is held back from the link stage, because two books that
both name a judge do not share a concept.

The tests here are the ones that matter for that:

  * the rule reproduces every hand label - 346 shared forms, each read
    by a person and called a person, a case, a term or junk;
  * the terms that look like names are not held: "vitamin A",
    "Type B", "neuropeptide Y", "world war II";
  * the names that look like terms are held: "Finlay CJ",
    "Donoghue v Stevenson", "Freud, S.";
  * every entry carries the id of the rule that held it, so the corpus
    can count what each rule turned away;
  * the books that corroborate a name are named in the settings, not in
    the code.
"""
import collections
import json
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import admission  # noqa: E402
from book2corpus.pipeline import Settings  # noqa: E402

FIXTURE = os.path.join(HERE, "tests", "fixtures",
                      "citation_tier_labels.json")


def load_labels():
    with open(FIXTURE, encoding="utf-8") as fh:
        return json.load(fh)


class TheHandLabels(unittest.TestCase):
    """The rule has to reproduce the labels a person wrote."""

    def setUp(self):
        self.data = load_labels()
        self.law = frozenset(self.data["law_books"])

    def test_every_form_the_tier_could_touch_is_labelled(self):
        self.assertGreater(len(self.data["items"]), 300)
        for item in self.data["items"]:
            self.assertIn(item["class"], ("person", "case", "term", "junk"))

    def test_the_rule_reproduces_the_labels(self):
        wrong = []
        for item in self.data["items"]:
            held, rule = admission.citation_tier(
                item["label"], books=item["books"],
                law_books=self.law,
                people_scope=item["people_scope"])
            wanted = item["class"] in ("person", "case")
            if held != wanted:
                wrong.append((item["label"], item["class"],
                              "held" if held else "kept", rule))
        self.assertEqual(wrong, [],
                         "the tier disagrees with the hand labels: %s"
                         % wrong[:12])

    def test_the_terms_that_look_like_names_are_kept(self):
        wanted = ["vitamin A", "Type A", "Type B", "vitamin D",
                  "neuropeptide Y", "world war II", "Generation Z",
                  "strong AI", "weak AI", "Ratio IQ", "Deviation IQ",
                  "substance P", "protein kinase C", "area MT",
                  "acetyl coenzyme A", "angiotensin II",
                  "Apolipoprotein E", "bipolar I", "bipolar II",
                  "monoamine oxidase A", "bisphenol A"]
        for label in wanted:
            held, rule = admission.citation_tier(label,
                                                books=["Kalat-2024"],
                                                law_books=self.law)
            self.assertFalse(held, "%r was held by %s" % (label, rule))

    def test_the_names_that_look_like_terms_are_held(self):
        cases = (("Donoghue v Stevenson", ["McDermott-2001"], False),
                 ("Cooper v Millea", ["Kelly-2018"], False),
                 ("State (Ryan) v Lennon", ["Kelly-2018"], False),
                 ("Finlay CJ", ["Kelly-2018"], False),
                 ("Brett MR", ["McDermott-2001"], False),
                 ("Abbott J", ["Kelly-2018"], False),
                 ("Freud, S.", ["Hogg-2022"], True),
                 ("Kahneman, Daniel", ["Hogg-2022"], True))
        for label, books, people in cases:
            held, rule = admission.citation_tier(label, books=books,
                                                law_books=self.law,
                                                people_scope=people)
            self.assertTrue(held, "%r was not held" % label)
            self.assertTrue(rule, "%r carried no rule" % label)

    def test_every_rule_is_used(self):
        used = set()
        for item in self.data["items"]:
            held, rule = admission.citation_tier(
                item["label"], books=item["books"],
                law_books=self.law,
                people_scope=item["people_scope"])
            if held:
                used.add(rule)
        self.assertEqual(used, set(["C01_case_shape", "C02_surname_given",
                                     "C03_judge_abbrev", "C04_judge_initial"]))


class TheScopeCensus(unittest.TestCase):
    """A name index is found by what it holds, not by its name."""

    def test_a_name_index_is_people_heavy(self):
        labels = ["Freud, S.", "Piaget, Jean", "Skinner, B. F.",
                  "Bandura, A.", "Zimbardo, P. G.", "Tulving, E."]
        self.assertTrue(admission.is_people_scope(labels))

    def test_a_chapter_is_not(self):
        labels = ["memory", "attention", "perception", "emotion",
                  "neural network", "long-term memory", "working memory"]
        self.assertFalse(admission.is_people_scope(labels))

    def test_a_small_scope_is_not(self):
        self.assertFalse(admission.is_people_scope(["Freud, S.", "Piaget, J."]))

    def test_the_census_does_not_use_the_single_letter_shape(self):
        labels = ["class a", "class b", "class c", "part i", "part ii"]
        self.assertFalse(admission.is_people_scope(labels))


class TheSettings(unittest.TestCase):
    """The law books are named in the settings, not in the code."""

    def test_the_law_books_are_listed(self):
        settings = Settings()
        law = (settings.get("index") or {}).get("law_books") or []
        self.assertIn("Law-of-Torts-2013", law)
        self.assertIn("Kelly-2018", law)
        self.assertNotIn("Kalat-2024", law)




class TheLabelSetIsComplete(unittest.TestCase):
    """Every form the tier could touch has a hand label.

    The labels live in the tool repo and the forms live in the corpus,
    so this test is skipped when the corpus is not on this machine.
    """

    CORPUS = os.path.expanduser("~/Documents/GitHub/textbooks")

    @staticmethod
    def fold(text):
        text = (text or "").replace(chr(0x2019), "'").replace(chr(0x2018), "'")
        return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()

    @unittest.skipUnless(os.path.isdir(os.path.join(CORPUS, "index", "terms")),
                         "the corpus is not on this machine")
    def test_every_shaped_form_in_the_corpus_is_labelled(self):
        terms_dir = os.path.join(self.CORPUS, "index", "terms")
        canon = collections.defaultdict(set)
        books = collections.defaultdict(set)
        for name in sorted(os.listdir(terms_dir)):
            if not name.endswith(".jsonl"):
                continue
            book = name[:-6]
            with open(os.path.join(terms_dir, name), encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    row = json.loads(line)
                    key = row.get("canonical") or row.get("label")
                    canon[key].add(row.get("label") or "")
                    books[key].add(book)
        short = re.compile(r"^[a-z]{1,2}\.?$")
        case = re.compile(r"(^|\s)v\.?(\s|$)", re.I)
        labelled = set(self.fold(item["label"])
                       for item in load_labels()["items"])
        missing = []
        for key, labels in canon.items():
            if len(books[key]) < 2:
                continue
            shaped = False
            for label in labels:
                words = label.split()
                last = words[-1].strip(",.").lower() if words else ""
                if (case.search(label) or "," in label
                        or (short.match(last) and len(words) >= 2)):
                    shaped = True
            if not shaped:
                continue
            if not any(self.fold(one) in labelled for one in labels):
                missing.append((key, sorted(labels)))
        self.assertEqual(missing, [],
                         "forms with no hand label: %s" % missing[:10])

if __name__ == "__main__":
    unittest.main()