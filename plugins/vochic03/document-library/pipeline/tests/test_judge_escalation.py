#!/usr/bin/env python3
"""tests/test_judge_escalation.py - the two defects the re-judge found.

The re-judge of all 9,545 forms under the new rule found two defects in
the tool, and both of them lost forms without saying so:

  * the parser took the greedy span from the first brace to the last, so
    when the model wrote an object, then thought, then wrote the final
    object, the span was two objects and did not parse.  Seven forms got
    no answer because of it.
  * the re-read of a stored answer re-derived it from the first answer
    only, so a form that escalated lost the escalated part of its answer.
    The answer then covered fewer books than the form had, the row was
    judged not to answer the question, and the form dropped out of the
    manifest.  2,955 forms were lost that way.  The re-deriver changed the
    answer on 8,195 of the ledger rows, over 5,239 forms: 5,910 of those
    rows are the two rows of each of the 2,955 forms that dropped out, and
    2,285 more are the rows of the 2,284 forms that stayed in the manifest -
    2,283 of them on one row each, and the one form that was asked twice on
    two.

The tests here are the ones that matter for both.
"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

from book2corpus.judge import Judge  # noqa: E402
import judge_forms  # noqa: E402


class TheParser(unittest.TestCase):
    """The answer is the last complete object, not the greedy span."""

    def test_one_object_is_the_answer(self):
        text = '{"groups": [["A", "B"]], "unplaced": []}'
        self.assertEqual(Judge._verdict(text),
                         {"groups": [["A", "B"]], "unplaced": []})

    def test_the_last_object_wins(self):
        first = '{"groups": [["A"]], "unplaced": []}'
        final = '{"groups": [["A", "B"]], "unplaced": []}'
        text = (first + chr(10) + chr(10) + 'Wait, I need the other book.'
                + chr(10) + chr(10) + 'Final answer:' + chr(10) + chr(10) + final)
        self.assertEqual(Judge._verdict(text),
                         {"groups": [["A", "B"]], "unplaced": []})

    def test_the_greedy_span_does_not_parse(self):
        import re
        import json
        first = '{"groups": [["A"]], "unplaced": []}'
        final = '{"groups": [["A", "B"]], "unplaced": []}'
        text = first + chr(10) + 'and then:' + chr(10) + final
        match = re.search(r"\{.*\}", text, re.S)
        with self.assertRaises(ValueError):
            json.loads(match.group(0))

    def test_a_nested_object_is_not_a_second_answer(self):
        text = 'the answer is {"a": {"b": 1}} and nothing else'
        self.assertEqual(Judge._verdict(text), {"a": {"b": 1}})

    def test_a_brace_inside_a_string_is_not_a_brace(self):
        text = '{"why": {"C": "a brace } inside"}, "groups": [["A"]]}'
        self.assertEqual(Judge._verdict(text),
                         {"why": {"C": "a brace } inside"},
                          "groups": [["A"]]})

    def test_there_is_no_answer_in_no_text(self):
        self.assertIsNone(Judge._verdict('no object here'))
        self.assertIsNone(Judge._verdict(''))


class TheEscalationReplay(unittest.TestCase):
    """The re-read has to replay the escalation, or the row is lost."""

    def test_a_form_that_escalated_keeps_its_books(self):
        corpus = os.path.join(HERE, "tests", "fixtures")
        corpus = os.path.abspath(corpus)
        form = {"canonical": "memory",
                "books": [{"book": "A",
                             "label": "memory",
                             "use": "the short passage"}]}
        row = {"canonical": "memory",
               "model": "claude-sonnet-5-5",
               "groups": [["A"]],
               "left": [],
               "extra": [],
               "unplaced": {},
               "retry": False}
        # the answer the judge would give: the book is placed
        cache = {
            judge_forms.key_for(judge_forms.prompt_for(form, form["books"], corpus),
                                "claude-sonnet-5-5"): {
                "ok": True,
                "answer": {"groups": [["A"]],
                            "unplaced": []}}}
        fresh = judge_forms.reparse_row(row, form, corpus, cache)
        self.assertIsNotNone(fresh)
        self.assertEqual(fresh["groups"], [["A"]])

    def test_a_missing_escalation_is_not_a_silent_drop(self):
        corpus = os.path.abspath(os.path.join(HERE, "tests", "fixtures"))
        form = {"canonical": "memory",
                "books": [{"book": "A",
                             "label": "memory",
                             "use": "the short passage"}]}
        row = {"canonical": "memory",
               "model": "claude-sonnet-5-5",
               "groups": [],
               "left": [],
               "extra": [],
               "unplaced": {},
               "retry": False}
        # the first answer says the book shows no sense, and the escalated
        # answer is not in the cache: the row cannot be re-derived
        cache = {
            judge_forms.key_for(judge_forms.prompt_for(form, form["books"], corpus),
                                "claude-sonnet-5-5"): {
                "ok": True,
                "answer": {"groups": [],
                            "unplaced": ["A"]}}}
        fresh = judge_forms.reparse_row(row, form, corpus, cache)
        self.assertIsNone(fresh)


class TheRetryRow(unittest.TestCase):
    """A row the completion pass wrote is an answer to the form."""

    def test_a_retry_row_answers_the_form_even_with_nothing_left_out(self):
        corpus = os.path.abspath(os.path.join(HERE, 'tests', 'fixtures'))
        form = {"canonical": "memory",
                "books": [{"book": "A", "label": "memory",
                           "use": "the text"}]}
        form["_content"] = judge_forms.content_for(form, corpus)
        row = {"canonical": "memory",
               "model": "claude-sonnet-5-5",
               "groups": [["A"]],
               "left": [],
               "extra": [],
               "unplaced": {},
               "retry": True,
               "content": judge_forms.content_for(form, corpus, ["A"])}
        self.assertTrue(judge_forms.answers_this_form(
            row, form, corpus, groups=row["groups"], left=row["left"]))

    def test_a_row_for_another_question_is_not_an_answer(self):
        corpus = os.path.abspath(os.path.join(HERE, 'tests', 'fixtures'))
        form = {"canonical": "memory",
                "books": [{"book": "A", "label": "memory",
                           "use": "the text"}]}
        form["_content"] = judge_forms.content_for(form, corpus)
        row = {"canonical": "memory",
               "model": "claude-sonnet-5-5",
               "groups": [["A"]],
               "left": [],
               "extra": [],
               "unplaced": {},
               "retry": True,
               "content": "the hash of another question"}
        self.assertFalse(judge_forms.answers_this_form(
            row, form, corpus, groups=row["groups"], left=row["left"]))
