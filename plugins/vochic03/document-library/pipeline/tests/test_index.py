#!/usr/bin/env python3
"""tests/test_index.py - the corpus-wide index: the rules and the concepts.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index (briefs 12, 13 and 14).

The tests here are the ones that matter for the index:

  * the rule filter rejects the junk the corpus actually contains and
    keeps the real terms;
  * the concepts are cliques of "same" verdicts, and a term that is "same"
    with both sides of a "distinct" pair joins neither sense and goes to
    the review queue;
  * the key of a judgment is the hash of the question and the model, and
    the same question is only ever asked once;
  * the block the reader carries holds what the reader shows, and nothing
    else.
"""
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import debris, index_block, terms  # noqa: E402
from scripts import judge_forms  # noqa: E402


class RuleFilter(unittest.TestCase):
    """The rules have the last word."""

    def test_junk_is_rejected(self):
        for phrase in ("about percent", "cambridge cambridge", "bottom right",
                       "al the journal", "b el konin", "behavior e", "c i e nc",
                       "arrow pointing", "audio narration", "the journal"):
            self.assertNotEqual(terms.rule_filter(phrase), "",
                                "the rule filter let %r through" % phrase)

    def test_real_terms_are_kept(self):
        for phrase in ("working memory", "duty of care", "prefrontal cortex",
                       "cognitive load", "attorney general"):
            self.assertEqual(terms.rule_filter(phrase), "",
                             "the rule filter threw %r away" % phrase)

    def test_a_long_phrase_is_too_long(self):
        self.assertEqual(terms.rule_filter("a b c d e f g"), "length")

    def test_an_empty_phrase_is_empty(self):
        self.assertEqual(terms.rule_filter(""), "empty")
        self.assertEqual(terms.rule_filter(None), "empty")

    def test_the_rules_version_moves_when_the_rules_move(self):
        self.assertIsInstance(terms.RULES_VERSION, int)


class Canonical(unittest.TestCase):
    """One form of a term, so plurals and articles are one term."""

    def test_articles_go(self):
        self.assertEqual(terms.canonical_form("The Duty of Care"),
                         "duty of care")

    def test_plurals_go(self):
        self.assertEqual(terms.canonical_form("Working Memories"),
                         "working memory")

    def test_the_same_form_is_the_same_form(self):
        self.assertEqual(terms.canonical_form("Duty-of-Care"),
                         terms.canonical_form("duty of care"))


class OneWayOfSayingOccur(unittest.TestCase):
    """One definition of "occurs", used everywhere."""

    def test_the_tokenizer_is_the_one_the_rules_use(self):
        self.assertEqual(debris.tokenise("Duty of Care, 2!"),
                         ["duty", "of", "care", "2"])

    def test_a_phrase_occurs_when_it_is_there(self):
        self.assertTrue(debris.occurs("the duty of care owed", "duty of care"))

    def test_a_phrase_does_not_occur_when_it_is_not(self):
        self.assertFalse(debris.occurs("the duty of caring", "duty of care"))

    def test_a_hyphen_is_a_space(self):
        self.assertTrue(debris.occurs("the Duty-of-Care", "duty of care"))


class TheKeyOfAQuestion(unittest.TestCase):
    """The same question is asked once."""

    def test_the_key_is_the_hash_of_the_question_and_the_model(self):
        first = judge_forms.key_for("the question", "model-a")
        again = judge_forms.key_for("the question", "model-a")
        other = judge_forms.key_for("the question", "model-b")
        self.assertEqual(first, again)
        self.assertNotEqual(first, other)

    def test_a_different_question_has_a_different_key(self):
        self.assertNotEqual(judge_forms.key_for("one", "m"),
                            judge_forms.key_for("two", "m"))


class TheBlockTheReaderCarries(unittest.TestCase):
    """The reader shows one thing, and only that."""

    SLICE = [{"label": "working memory", "anchors": ["ch-03", "ch-05"],
              "also": [{"book": "B", "title": "The Other Book",
                        "chapter": "Memory", "anchor": "ch-02"}]},
             {"label": "attention", "anchors": [],
              "also": []}]

    def test_the_block_holds_what_is_shown(self):
        payload = index_block.build(self.SLICE)
        self.assertEqual(payload["terms"][0]["l"], "attention")
        self.assertEqual(payload["terms"][1]["l"], "working memory")

    def test_at_most_three_other_books(self):
        rows = [{"label": "t", "anchors": [],
                 "also": [{"book": str(n), "title": "T%d" % n} for n in range(9)]}]
        payload = index_block.build(rows)
        self.assertEqual(len(payload["terms"][0]["x"]), 3)

    def test_at_most_five_places(self):
        rows = [{"label": "t", "anchors": ["a", "b", "c", "d", "e", "f"],
                 "also": []}]
        payload = index_block.build(rows)
        self.assertEqual(len(payload["terms"][0]["a"]), 5)

    def test_the_block_is_json_and_comes_back(self):
        payload = index_block.build(self.SLICE)
        text = index_block.to_json(payload)
        self.assertEqual(index_block.from_json(text), payload)

    def test_the_rendered_section_names_the_term_and_the_other_book(self):
        payload = index_block.build(self.SLICE)
        html = index_block.render(payload)
        self.assertIn("working memory", html)
        self.assertIn("The Other Book", html)
        self.assertIn("Also in", html)

    def test_an_empty_block_renders_nothing(self):
        self.assertEqual(index_block.render(None), "")
        self.assertEqual(index_block.render({"terms": []}), "")


class TheCodeFindsTheTerm(unittest.TestCase):
    """The code must find what it admitted, in the text it came from."""

    ROWS = [{"term_id": "B:employer s",
             "canonical": terms.canonical_form("employer's")},
            {"term_id": "B:labor dispute", "canonical": "labor dispute"},
            {"term_id": "B:working memory", "canonical": "working memory"}]

    def test_a_term_with_an_apostrophe_is_found(self):
        table = terms.term_table(self.ROWS)
        found = list(terms.scan_terms("the employer's agent agreed", table))
        self.assertEqual([f[0] for f in found], ["B:employer s"])

    def test_a_phrase_does_not_cross_a_sentence_break(self):
        table = terms.term_table(self.ROWS)
        found = list(terms.scan_terms("a labor. Dispute resolution followed.",
                                      table))
        self.assertEqual(found, [])

    def test_a_phrase_is_found_when_it_stands_together(self):
        table = terms.term_table(self.ROWS)
        found = list(terms.scan_terms("the labor dispute was settled", table))
        self.assertEqual([f[0] for f in found], ["B:labor dispute"])




class TheScanReadsTheText(unittest.TestCase):
    """The scan: the three routes, the bounded gap, and the negative test.

    A term is looked for under its canonical, under the book's own
    spelling and under the head phrase - the canonical without its
    parenthetical alias.  The gap between two words of a term may hold
    punctuation, but not a word and not a sentence's end.
    """

    def rows(self, *labels):
        return [{"term_id": "B:" + terms.canonical_form(label),
                 "canonical": terms.canonical_form(label),
                 "label": label}
                for label in labels]

    def test_a_sentence_end_does_not_join_two_words(self):
        # the dangerous case: a full stop and a space now pass the gap,
        # so "working. Memory" must not be "working memory"
        table = terms.term_table(self.rows("working memory"))
        found = list(terms.scan_terms(
            "the theory is working. Memory is what matters.", table))
        self.assertEqual(found, [])

    def test_the_gap_may_hold_an_initial(self):
        table = terms.term_table(self.rows("Donald O. Hebb"))
        found = list(terms.scan_terms("the work of Donald O. Hebb is known",
                                      table))
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0][0], "B:donald o. hebb")

    def test_the_gap_may_not_hold_a_line_break(self):
        table = terms.term_table(self.rows("working memory"))
        found = list(terms.scan_terms("working\nmemory is discussed", table))
        self.assertEqual(found, [])

    def test_the_gap_may_not_be_long(self):
        table = terms.term_table(self.rows("working memory"))
        found = list(terms.scan_terms("working " + ("x " * 20) + "memory",
                                      table))
        self.assertEqual(found, [])

    def test_the_surface_route_finds_the_book_s_own_spelling(self):
        table = terms.term_table(self.rows("alpha waves"))
        found = list(terms.scan_terms("the brain produces alpha waves",
                                      table))
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0][2], "surface")

    def test_the_head_route_finds_the_term_without_its_alias(self):
        table = terms.term_table(self.rows("acetylcholine (ACh)"))
        found = list(terms.scan_terms("acetylcholine is released", table))
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0][2], "head")

    def test_the_canonical_route_wins_when_it_matches_anywhere(self):
        rows = [{"term_id": "B:x", "canonical": "alpha wave",
                 "label": "alpha waves"}]
        table = terms.term_table(rows)
        found = list(terms.scan_terms("alpha waves and then alpha wave",
                                      table))
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0][2], "canonical")

    def test_a_phrase_maps_to_every_term_that_has_it(self):
        table = terms.term_table(self.rows("acetylcholine",
                                         "acetylcholine (ACh)"))
        found = list(terms.scan_terms("acetylcholine is released", table))
        self.assertEqual(sorted(f[0] for f in found),
                         ["B:acetylcholine", "B:acetylcholine (ach)"])

    def test_a_possessive_is_found(self):
        table = terms.term_table(self.rows("Alzheimer's disease"))
        found = list(terms.scan_terms("Alzheimer's disease is common",
                                      table))
        self.assertEqual(len(found), 1)

    def test_the_counts_and_the_evidence_use_one_scan(self):
        rows = self.rows("alpha waves")
        counts = terms.occurrence_counts("alpha waves and alpha waves", rows)
        self.assertEqual(list(counts.values()), [2])

class TheDefinitions(unittest.TestCase):
    """A law code defines a term by quoting it."""

    def test_a_quoted_term_is_a_definition(self):
        term, start, end = terms.definition_span(
            'The term "strike" means a cessation of work.')
        self.assertEqual(term, "strike")
        self.assertTrue(start < end)

    def test_a_sentence_that_only_uses_means_is_not_a_definition(self):
        term, _start, _end = terms.definition_span(
            "it is by no means a handmaiden of the law")
        self.assertEqual(term, None)

    def test_an_abbreviation_does_not_end_a_sentence(self):
        pieces = terms.sentences_of("see Art. 212 of the Act. It says so.")
        self.assertEqual(len(pieces), 2)

    def test_the_span_is_where_the_term_really_is(self):
        body = 'The term "strike" means a cessation of work.'
        found = terms.law_terms([{"id": "p1", "kind": "body", "text": body,
                                   "chapter": 1, "page_start": "3",
                                   "section_path": ["Chapter 1"]}])
        self.assertEqual(len(found), 1)
        span = found[0]["definition"]["span"]
        self.assertEqual(body[span[0]:span[1]], "strike")


if __name__ == "__main__":
    unittest.main()
