#!/usr/bin/env python3
"""tests/test_forms.py - the link stage: the forms, the groups, the concepts.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index (brief 16).

The tests here are the ones that matter for the link stage:

  * a form with many books is split into chunks that share an anchor book,
    so the chunks can be put back together;
  * a book the model did not place, or placed twice, is not guessed at: it
    goes to the review queue;
  * the concepts are the groups the model made, and a group of one book is
    not a concept.
"""
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from scripts import judge_forms  # noqa: E402


def form(canonical, books):
    """A form: one canonical term, and the books that have it."""
    return {"canonical": canonical,
            "books": [{"book": book, "label": canonical, "use": "in the text"}
                      for book in books]}


class Blocks(unittest.TestCase):
    """A big form is split, and the pieces share an anchor."""

    def test_a_small_form_is_one_block(self):
        blocks = judge_forms.blocks_of(form("x", ["A", "B", "C"]), "/nowhere")
        self.assertEqual(len(blocks), 1)
        self.assertEqual(len(blocks[0]), 3)

    def test_a_big_form_is_split(self):
        books = ["B%02d" % n for n in range(25)]
        blocks = judge_forms.blocks_of(form("x", books), "/nowhere")
        self.assertTrue(len(blocks) > 1)
        for block in blocks:
            self.assertTrue(len(block) <= judge_forms.MAX_BOOKS_PER_CALL)

    def test_every_block_has_the_anchor_book(self):
        books = ["B%02d" % n for n in range(25)]
        blocks = judge_forms.blocks_of(form("x", books), "/nowhere")
        for block in blocks:
            self.assertEqual(block[0]["book"], books[0])

    def test_no_book_is_lost_in_the_split(self):
        books = ["B%02d" % n for n in range(25)]
        blocks = judge_forms.blocks_of(form("x", books), "/nowhere")
        placed = set(item["book"] for block in blocks for item in block)
        self.assertEqual(placed, set(books))


class Groups(unittest.TestCase):
    """The answer is checked by the code, not taken on trust."""

    def test_the_groups_are_kept(self):
        answer = {"groups": [["A", "B"], ["C"]]}
        clean, left, extra, unplaced = judge_forms.parse_groups(
            answer, [{"book": "A"}, {"book": "B"}, {"book": "C"}])
        self.assertEqual(clean, [["A", "B"], ["C"]])
        self.assertEqual(left, [])
        self.assertEqual(extra, [])

    def test_a_book_the_model_left_out_goes_to_the_review(self):
        answer = {"groups": [["A", "B"]]}
        clean, left, extra, unplaced = judge_forms.parse_groups(
            answer, [{"book": "A"}, {"book": "B"}, {"book": "C"}])
        self.assertEqual(left, ["C"])

    def test_a_book_in_two_groups_is_placed_once(self):
        answer = {"groups": [["A", "B"], ["B", "C"]]}
        clean, left, extra, unplaced = judge_forms.parse_groups(
            answer, [{"book": "A"}, {"book": "B"}, {"book": "C"}])
        self.assertEqual(sorted(book for group in clean for book in group),
                         ["A", "B", "C"])

    def test_a_book_that_does_not_have_the_term_is_refused(self):
        answer = {"groups": [["A", "Nowhere"]]}
        clean, left, extra, unplaced = judge_forms.parse_groups(
            answer, [{"book": "A"}])
        self.assertEqual(extra, ["Nowhere"])
        self.assertEqual(left, [])

    def test_an_answer_that_is_not_a_grouping_is_refused(self):
        with self.assertRaises(ValueError):
            judge_forms.parse_groups({"groups": "no"}, [{"book": "A"}])


class TheSamePartition(unittest.TestCase):
    """The pilot compares the two models by the pairs they put together."""

    def test_the_same_groups_are_the_same_partition(self):
        self.assertTrue(judge_forms._same_partition([["A", "B"], ["C"]],
                                                     [["C"], ["B", "A"]]))

    def test_a_different_pair_is_a_different_partition(self):
        self.assertFalse(judge_forms._same_partition([["A", "B"], ["C"]],
                                                      [["A", "C"], ["B"]]))

    def test_a_split_is_counted(self):
        # a group of three is one sense: it makes no split
        self.assertEqual(judge_forms._splits([["A", "B", "C"]]), 0)
        # two groups of two and one put two pairs apart
        self.assertEqual(judge_forms._splits([["A", "B"], ["C"]]), 2)


if __name__ == "__main__":
    unittest.main()


class Unplaced(unittest.TestCase):
    """A book whose passage gives no sense is not a sense of its own."""

    def test_a_book_named_unplaced_is_neither_placed_nor_left(self):
        answer = {"groups": [["A", "B"]], "unplaced": ["C"],
                  "why": {"C": "the passage is a contents line"}}
        clean, left, extra, unplaced = judge_forms.parse_groups(
            answer, [{"book": "A"}, {"book": "B"}, {"book": "C"}])
        self.assertEqual(clean, [["A", "B"]])
        self.assertEqual(left, [])
        self.assertEqual(unplaced, {"C": "the passage is a contents line"})

    def test_a_book_with_no_reason_still_has_one(self):
        answer = {"groups": [["A", "B"]], "unplaced": ["C"]}
        clean, left, extra, unplaced = judge_forms.parse_groups(
            answer, [{"book": "A"}, {"book": "B"}, {"book": "C"}])
        self.assertIn("C", unplaced)
        self.assertTrue(unplaced["C"])

    def test_a_book_that_is_neither_named_nor_unplaced_goes_to_the_review(self):
        answer = {"groups": [["A", "B"]]}
        clean, left, extra, unplaced = judge_forms.parse_groups(
            answer, [{"book": "A"}, {"book": "B"}, {"book": "C"}])
        self.assertEqual(left, ["C"])
        self.assertEqual(unplaced, {})

    def test_an_unplaced_book_answers_the_form(self):
        form = {"canonical": "memory",
                "books": [{"book": "A", "label": "memory", "use": "x"},
                          {"book": "B", "label": "memory", "use": "y"}]}
        form["_content"] = judge_forms.content_for(form, "/nowhere")
        row = {"key": "k", "canonical": "memory", "groups": [["A", "B"]],
               "left": [], "extra": [], "model": "m", "calls": 1,
               "tokens_in": 1, "tokens_out": 1,
               "unplaced": {"B": "the passage gives no sense"}}
        self.assertTrue(judge_forms.answers_this_form(row, form, "/nowhere"))


class TheWindow(unittest.TestCase):
    """The judge reads the narrow passage first, and asks for the wide one."""

    def test_the_first_question_shows_the_narrow_window(self):
        self.assertEqual(judge_forms.EVIDENCE_NARROW, 300)
        long_text = "x" * 5000
        books = [{"book": "A", "label": "memory", "use": long_text}]
        item = dict(books[0])
        item["title"] = "A"
        prompt = judge_forms.prompt_for(
            {"canonical": "memory", "books": books}, [item], "/nowhere")
        self.assertIn("x" * 300, prompt)
        self.assertNotIn("x" * 301, prompt)

    def test_the_escalation_shows_the_wide_passage(self):
        books = [{"book": "A", "label": "memory", "use": "narrow",
                  "wide": "the wide passage around the term"}]
        item = dict(books[0])
        item["title"] = "A"
        prompt = judge_forms.escalate_prompt(
            {"canonical": "memory"}, [item], [["A"]], {"A"}, "/nowhere")
        self.assertIn("the wide passage around the term", prompt)

    def test_an_escalated_book_joins_the_group_it_belongs_to(self):
        groups = [["A", "B"], ["C"]]
        merged = judge_forms.merge_escalation(groups, [["A", "B", "D"]], {"D"})
        self.assertIn(["A", "B", "D"], merged)
        self.assertEqual(len(merged), 2)

    def test_an_escalated_book_on_its_own_is_a_sense_of_its_own(self):
        groups = [["A", "B"], ["C"]]
        merged = judge_forms.merge_escalation(groups, [["D"]], {"D"})
        self.assertIn(["D"], merged)
        self.assertEqual(len(merged), 3)
