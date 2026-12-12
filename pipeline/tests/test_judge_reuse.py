#!/usr/bin/env python3
"""tests/test_judge_reuse.py - the judge's reuse rule.

The reuse has to be by the question, not by the name.  A form whose
books changed, or whose evidence changed, is a different question, and
the answer to the old question is not an answer to the new one.  That
is the defect this rule was written to end: the rebuild admitted ten
thousand terms, so most forms gained books, and the old rule reused
the answers to the questions it had asked before.

The tests here are the ones that matter for that:

  * the same question has the same key, and a different question has
    a different key;
  * a row about other books does not answer the form;
  * a row about another question does not answer the form;
  * a row written before the hash of the question was kept is taken on
    trust;
  * the retry of a form is its own question, with its own key;
  * the last answer to a form is the answer.
"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

import judge_forms  # noqa: E402

# a corpus that is not there: the title of a book falls back to its
# name, which is enough for the questions the judge asks
CORPUS = "/nonexistent-corpus"


def make_form(canonical, books, evidence="the text"):
    row = {"canonical": canonical,
           "books": [{"book": book, "label": canonical, "use": evidence}
                     for book in books]}
    row["_content"] = judge_forms.content_for(row, CORPUS)
    return row


def make_row(form, groups, left=None, content="__content__", retry=False):
    row = {"key": "k", "canonical": form["canonical"],
           "groups": [list(group) for group in groups],
           "left": list(left or []), "extra": [], "model": "m",
           "calls": 1, "tokens_in": 10, "tokens_out": 5}
    if content == "__content__":
        content = form["_content"]
    if content is not None:
        row["content"] = content
    if retry:
        row["retry"] = True
    return row


class TheKey(unittest.TestCase):
    """The same question, the same key; another question, another key."""

    def test_the_same_question_has_the_same_key(self):
        one = make_form("memory", ["A", "B"])
        two = make_form("memory", ["A", "B"])
        self.assertEqual(judge_forms.form_key(one, "m"),
                         judge_forms.form_key(two, "m"))

    def test_other_books_are_another_question(self):
        one = make_form("memory", ["A", "B"])
        two = make_form("memory", ["A", "B", "C"])
        self.assertNotEqual(judge_forms.form_key(one, "m"),
                            judge_forms.form_key(two, "m"))

    def test_other_evidence_is_another_question(self):
        one = make_form("memory", ["A", "B"], evidence="first")
        two = make_form("memory", ["A", "B"], evidence="second")
        self.assertNotEqual(judge_forms.form_key(one, "m"),
                            judge_forms.form_key(two, "m"))

    def test_another_model_is_another_question(self):
        form = make_form("memory", ["A", "B"])
        self.assertNotEqual(judge_forms.form_key(form, "m"),
                            judge_forms.form_key(form, "n"))


class TheAnswer(unittest.TestCase):
    """A row answers the form only when it answered that question."""

    def test_a_row_for_other_books_does_not_answer(self):
        form = make_form("memory", ["A", "B", "C"])
        row = make_row(form, [["A", "B"]])
        self.assertFalse(judge_forms.answers_this_form(row, form, CORPUS))

    def test_a_row_for_another_question_does_not_answer(self):
        form = make_form("memory", ["A", "B"])
        row = make_row(form, [["A", "B"]], content="something else")
        self.assertFalse(judge_forms.answers_this_form(row, form, CORPUS))

    def test_a_row_without_the_hash_is_taken_on_trust(self):
        form = make_form("memory", ["A", "B"])
        row = make_row(form, [["A", "B"]], content=None)
        self.assertTrue(judge_forms.answers_this_form(row, form, CORPUS))

    def test_the_retry_answers_the_form(self):
        form = make_form("memory", ["A", "B"])
        left = ["B"]
        content = judge_forms.content_for(form, CORPUS, left)
        row = make_row(form, [["A"]], left=left, content=content, retry=True)
        self.assertTrue(judge_forms.answers_this_form(row, form, CORPUS))


class TheLedger(unittest.TestCase):
    """The last answer to a form is the answer."""

    def test_the_last_valid_answer_wins(self):
        form = make_form("memory", ["A", "B"])
        first = make_row(form, [["A"], ["B"]])
        second = make_row(form, [["A", "B"]])
        decided, incomplete = judge_forms.current_rows(
            [first, second], [form], CORPUS)
        self.assertIn("memory", decided)
        self.assertNotIn("memory", incomplete)
        self.assertEqual(decided["memory"], second)

    def test_an_incomplete_answer_is_kept_apart(self):
        form = make_form("memory", ["A", "B"])
        row = make_row(form, [["A"]], left=["B"])
        decided, incomplete = judge_forms.current_rows(
            [row], [form], CORPUS)
        self.assertNotIn("memory", decided)
        self.assertIn("memory", incomplete)

    def test_a_row_for_another_form_is_ignored(self):
        form = make_form("memory", ["A", "B"])
        other = make_form("attention", ["A", "B"])
        row = make_row(other, [["A", "B"]])
        decided, incomplete = judge_forms.current_rows(
            [row], [form], CORPUS)
        self.assertEqual(decided, {})
        self.assertEqual(incomplete, {})




class TheTitle(unittest.TestCase):
    """The question shows a title, so the answer may name a title.

    Three books carry a title in their manifest that is not their key:
    "Law of Torts", "Contract Law" and "All Students Can Succeed".  The
    model answers with the title it was shown, and a title that is not
    read back to its key is a book that was never placed.
    """

    def test_a_title_is_read_back_to_its_key(self):
        books = [{"book": "Law-of-Torts-2013", "title": "Law of Torts"},
                 {"book": "Kalat-2024", "title": "Kalat-2024"}]
        parsed = {"groups": [["Law of Torts", "Kalat-2024"]]}
        clean, left, extra, unplaced = judge_forms.parse_groups(parsed, books)
        self.assertEqual(clean, [["Kalat-2024", "Law-of-Torts-2013"]])
        self.assertEqual(left, [])
        self.assertEqual(extra, [])

    def test_a_title_is_matched_case_insensitively(self):
        books = [{"book": "Law-of-Torts-2013", "title": "Law of Torts"}]
        parsed = {"groups": [["law of torts"]]}
        clean, left, extra, unplaced = judge_forms.parse_groups(parsed, books)
        self.assertEqual(clean, [["Law-of-Torts-2013"]])
        self.assertEqual(left, [])

    def test_a_name_that_is_not_a_book_is_still_extra(self):
        books = [{"book": "Kalat-2024", "title": "Kalat-2024"}]
        parsed = {"groups": [["Kalat-2024", "Some Other Book"]]}
        clean, left, extra, unplaced = judge_forms.parse_groups(parsed, books)
        self.assertEqual(clean, [["Kalat-2024"]])
        self.assertEqual(left, [])
        self.assertEqual(extra, ["Some Other Book"])

class TheJudge(unittest.TestCase):
    """One judge for the corpus: another model answer is history."""

    def test_a_row_from_another_judge_does_not_answer_the_form(self):
        form = make_form("memory", ["A", "B"])
        row = make_row(form, [["A", "B"]])
        row["model"] = "another-model"
        decided, incomplete = judge_forms.current_rows(
            [row], [form], CORPUS, model="the-model")
        self.assertEqual(decided, {})
        self.assertEqual(incomplete, {})

    def test_a_row_from_this_judge_answers_the_form(self):
        form = make_form("memory", ["A", "B"])
        row = make_row(form, [["A", "B"]])
        decided, incomplete = judge_forms.current_rows(
            [row], [form], CORPUS, model="m")
        self.assertIn("memory", decided)
        self.assertEqual(incomplete, {})


if __name__ == "__main__":
    unittest.main()