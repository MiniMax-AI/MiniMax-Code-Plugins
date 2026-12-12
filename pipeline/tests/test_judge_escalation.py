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

    def test_a_book_the_escalation_left_out_is_not_lost(self):
        # the escalated answer leaves a book out: it is a book the answer did
        # not cover, so it goes to the review queue and the completion pass
        # asks the form again with it named.  Dropping it loses the book from
        # the manifest, and the form drops with it.
        corpus = os.path.abspath(os.path.join(HERE, "tests", "fixtures"))
        form = {"canonical": "memory",
                "books": [{"book": "A", "label": "memory", "use": "the short passage"},
                          {"book": "B", "label": "memory", "use": "the short passage"}]}
        row = {"canonical": "memory",
               "model": "claude-sonnet-5-5",
               "groups": [["A"]],
               "left": [],
               "extra": [],
               "unplaced": {},
               "retry": False}
        model = "claude-sonnet-5-5"
        chunk = form["books"]
        narrow = judge_forms.key_for(judge_forms.prompt_for(form, chunk, corpus), model)
        escalated = set(["B"])
        wide = judge_forms.key_for(
            judge_forms.escalate_prompt(form, chunk, [["A"]], escalated, corpus), model)
        cache = {
            narrow: {"ok": True,
                     "answer": {"groups": [["A"]], "unplaced": ["B"]}},
            wide: {"ok": True,
                    "answer": {"groups": [], "unplaced": []}}}
        fresh = judge_forms.reparse_row(row, form, corpus, cache)
        self.assertIsNotNone(fresh)
        self.assertEqual(fresh["left"], ["B"])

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


class TheCompletionPass(unittest.TestCase):
    """A form that left a book out is asked again with it named."""

    def test_a_reused_row_that_left_a_book_out_is_completed(self):
        # the row was not asked in this run: it was reused.  A reused answer
        # that leaves a book out leaves the same hole, so the form is asked
        # again with the book named.
        rows = [{"canonical": "memory", "model": "claude-sonnet-5-5",
                 "groups": [["A"]], "left": ["B"], "extra": [],
                 "unplaced": {}, "retry": False}]
        unplaced, dropped, asked_once = judge_forms.forms_to_complete(rows)
        self.assertEqual(unplaced, {"memory": ["B"]})
        self.assertEqual(dropped, {})
        self.assertEqual(asked_once, set())

    def test_an_escalated_row_that_dropped_a_book_is_completed(self):
        rows = [{"canonical": "memory", "model": "claude-sonnet-5-5",
                 "groups": [["A"]], "left": [], "extra": [],
                 "unplaced": {}, "retry": False,
                 "escalated": ["B"]}]
        unplaced, dropped, asked_once = judge_forms.forms_to_complete(rows)
        self.assertEqual(unplaced, {})
        self.assertEqual(dropped, {"memory": ["B"]})

    def test_a_form_asked_twice_is_not_asked_a_third_time(self):
        rows = [{"canonical": "memory", "model": "claude-sonnet-5-5",
                 "groups": [["A"]], "left": ["B"], "extra": [],
                 "unplaced": {}, "retry": True}]
        unplaced, dropped, asked_once = judge_forms.forms_to_complete(rows)
        self.assertEqual(unplaced, {})
        self.assertEqual(asked_once, set(["memory"]))


class TheCompletionSelector(unittest.TestCase):
    """The completion pass reads the rows the manifest carries.

    The ledger keeps every answer ever given, and the completion pass
    used to read the first answer it found for a form: an answer from
    another judge, or an answer to another question, could hide the
    answer that left the book out, and the form was never asked again.
    The corpus had one form short a book because of it.

    The rows are now the rows the manifest carries, one for each form,
    and a retry counts only when this judge asked it.
    """

    MODEL = "claude-sonnet-5-5"
    OTHER = "another-judge"

    def make_form(self):
        corpus = os.path.abspath(os.path.join(HERE, "tests", "fixtures"))
        form = {"canonical": "memory",
                "books": [{"book": "A", "label": "memory", "use": "the text"},
                          {"book": "B", "label": "memory", "use": "the text"}]}
        form["_content"] = judge_forms.content_for(form, corpus)
        return form, corpus

    def make_history(self, form):
        """The ledger as it stood: an answer of another judge, the answer
        of this judge with a book left out, and a retry of the other."""
        old = {"canonical": "memory", "model": self.OTHER,
               "groups": [["A", "B"]], "left": [], "extra": [],
               "unplaced": {}, "content": form["_content"]}
        hole = {"canonical": "memory", "model": self.MODEL,
                "groups": [["A"]], "left": ["B"], "extra": [],
                "unplaced": {}, "content": form["_content"]}
        retry = {"canonical": "memory", "model": self.OTHER, "retry": True,
                 "groups": [["A", "B"]], "left": [], "extra": [],
                 "unplaced": {}, "content": "another question"}
        return [old, hole, retry]

    def complete(self, history, form, corpus):
        """The completion pass over a ledger, the way the run does it."""
        latest = judge_forms.manifest_rows(history, [form], corpus, None,
                                            model=self.MODEL)
        return judge_forms.forms_to_complete(list(latest.values()),
                                              model=self.MODEL)

    def test_the_old_path_could_not_see_the_hole(self):
        # the first answer the ledger holds for the form is the answer of
        # another judge, and it is complete: the old pass read it, saw no
        # hole, and asked nothing.  The form stayed short a book.
        form, corpus = self.make_form()
        history = self.make_history(form)
        old = judge_forms.forms_to_complete_legacy(history)
        self.assertEqual(old[0], {})
        self.assertEqual(old[1], {})
        unplaced, dropped, asked_once = self.complete(history, form, corpus)
        self.assertEqual(unplaced, {"memory": ["B"]})
        self.assertEqual(dropped, {})
        self.assertEqual(asked_once, set())

    def test_a_retry_by_another_judge_does_not_block_this_one(self):
        # the form was asked again by another judge: under the rule of one
        # judge for the corpus, that answer is history and not an answer,
        # so the judge of the corpus is asked again
        rows = [{"canonical": "memory", "model": self.OTHER,
                 "groups": [["A"]], "left": ["B"], "extra": [],
                 "unplaced": {}, "retry": True}]
        unplaced, dropped, asked_once = judge_forms.forms_to_complete(
            rows, model=self.MODEL)
        self.assertEqual(asked_once, set())
        unplaced, dropped, asked_once = judge_forms.forms_to_complete(
            rows, model=self.OTHER)
        self.assertEqual(asked_once, set(["memory"]))

    def test_the_retry_that_closed_the_hole_ends_the_pass(self):
        # the retry of this judge placed the book: the form is complete,
        # and it is not asked a third time
        form, corpus = self.make_form()
        history = self.make_history(form)
        history = history + [{
            "canonical": "memory", "model": self.MODEL, "retry": True,
            "groups": [["A", "B"]], "left": [], "extra": [],
            "unplaced": {},
            "content": judge_forms.content_for(form, corpus, ["B"])}]
        unplaced, dropped, asked_once = self.complete(history, form, corpus)
        self.assertEqual(unplaced, {})
        self.assertEqual(dropped, {})
        self.assertEqual(asked_once, set(["memory"]))

    def test_the_order_of_the_ledger_does_not_matter(self):
        form, corpus = self.make_form()
        history = self.make_history(form)
        first = self.complete(history, form, corpus)
        for order in ([2, 0, 1], [1, 2, 0], [2, 1, 0], [1, 0, 2]):
            shuffled = [history[index] for index in order]
            self.assertEqual(self.complete(shuffled, form, corpus), first)

    def test_the_two_paths_agree_where_the_old_one_could_see(self):
        # a ledger with one answer, from this judge, about this question:
        # the two paths have to agree, or the repair changed the corpus
        form, corpus = self.make_form()
        row = {"canonical": "memory", "model": self.MODEL,
               "groups": [["A"]], "left": ["B"], "extra": [],
               "unplaced": {}, "content": form["_content"]}
        old = judge_forms.forms_to_complete_legacy([row])
        new = judge_forms.forms_to_complete([row], model=self.MODEL)
        self.assertEqual(old, new)

    def test_the_switch_turns_the_old_path_on(self):
        rows = [{"canonical": "memory", "model": self.MODEL,
                 "groups": [["A"]], "left": ["B"], "extra": [],
                 "unplaced": {}, "retry": False}]
        self.assertEqual(judge_forms.forms_to_complete(rows,
                                                        selector="legacy"),
                         judge_forms.forms_to_complete_legacy(rows))

    def test_a_complete_form_is_not_asked_again(self):
        form, corpus = self.make_form()
        history = [{"canonical": "memory", "model": self.MODEL,
                    "groups": [["A", "B"]], "left": [], "extra": [],
                    "unplaced": {}, "content": form["_content"]}]
        unplaced, dropped, asked_once = self.complete(history, form, corpus)
        self.assertEqual(unplaced, {})
        self.assertEqual(dropped, {})
        self.assertEqual(asked_once, set())