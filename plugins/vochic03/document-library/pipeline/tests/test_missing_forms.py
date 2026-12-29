#!/usr/bin/env python3
"""tests/test_missing_forms.py - a form with no answer is not decided.

A call that fails is missing data, not a verdict.  The link stage used to
skip such a form in silence: the run finished with exit 0 and the corpus
carried fewer rows in its manifest than it had forms, with nothing written
down about the difference.  The stage now writes the forms that got no
answer to index/links/missing-forms.jsonl, says so on the console and exits
non-zero, so that a silent loss cannot pass for a build.
"""
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock
from contextlib import redirect_stdout

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

import judge_forms  # noqa: E402


def configure_library(case):
    """Keep these simulated judgements independent of any real library."""
    with open(os.path.join(HERE, "settings", "pipeline.json"), encoding="utf-8") as fh:
        settings = json.load(fh)
    settings["corpus_root"] = case.corpus
    path = os.path.join(case.corpus, "pipeline.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(settings, fh)
    patch = mock.patch.dict(os.environ, {"B2C_SETTINGS": path})
    patch.start()
    case.addCleanup(patch.stop)


class SilentJudge(object):
    """A judge that answers nothing: the call fails, as it can."""

    def __init__(self, settings, ledger, breaker, cache_path=None):
        self.cache = {}

    def text(self, prompt, key, model):
        return {"answer": "not json at all",
                "tokens_in": 10, "tokens_out": 5}


class AnsweringJudge(object):
    """A judge that answers: the run has nothing to report."""

    def __init__(self, settings, ledger, breaker, cache_path=None):
        self.cache = {}

    def text(self, prompt, key, model):
        return {"answer": {"groups": [["A", "B"]]},
                "tokens_in": 10, "tokens_out": 5}


class TheMissingForms(unittest.TestCase):
    """The forms that got no answer are written down, and the run fails."""

    def setUp(self):
        self.corpus = tempfile.mkdtemp(prefix="b2c-missing-")
        os.makedirs(os.path.join(self.corpus, "index", "links"))
        os.makedirs(os.path.join(self.corpus, "index", "manifest"))
        form = {"canonical": "memory",
                "books": [{"book": "A", "label": "memory",
                           "use": "the text"},
                          {"book": "B", "label": "memory",
                           "use": "the text"}]}
        with open(os.path.join(self.corpus, "index", "links",
                               "forms.jsonl"), "w",
                  encoding="utf-8") as fh:
            fh.write(json.dumps(form) + "\n")
        configure_library(self)
        self.judge = judge_forms.Judge

    def tearDown(self):
        judge_forms.Judge = self.judge
        shutil.rmtree(self.corpus, ignore_errors=True)

    def run_the_stage(self, judge):
        judge_forms.Judge = judge
        out = io.StringIO()
        with redirect_stdout(out):
            code = judge_forms.main(["--corpus-root", self.corpus])
        return code, out.getvalue()

    def the_missing_file(self):
        path = os.path.join(self.corpus, "index", "links",
                            "missing-forms.jsonl")
        if not os.path.exists(path):
            return None
        with open(path, encoding="utf-8") as fh:
            return [json.loads(line) for line in fh if line.strip()]

    def test_a_form_with_no_answer_is_written_down(self):
        code, printed = self.run_the_stage(SilentJudge)
        rows = self.the_missing_file()
        self.assertIsNotNone(rows)
        self.assertEqual([row["canonical"] for row in rows], ["memory"])
        self.assertEqual(rows[0]["reason"],
                         "the judge did not answer")
        self.assertIn("MISSING", printed)

    def test_the_run_fails_when_a_form_got_no_answer(self):
        code, printed = self.run_the_stage(SilentJudge)
        self.assertEqual(code, 2)

    def test_a_run_with_every_answer_writes_no_missing_file(self):
        code, printed = self.run_the_stage(AnsweringJudge)
        self.assertEqual(code, 0)
        self.assertIsNone(self.the_missing_file())

    def test_the_manifest_carries_the_form_the_judge_answered(self):
        self.run_the_stage(AnsweringJudge)
        path = os.path.join(self.corpus, "index", "manifest", "link.jsonl")
        with open(path, encoding="utf-8") as fh:
            rows = [json.loads(line) for line in fh if line.strip()]
        self.assertEqual([row["unit"] for row in rows], ["memory"])


if __name__ == "__main__":
    unittest.main()


class TheDroppedForm(unittest.TestCase):
    """A form the ledger answers and the manifest does not carry is an error."""

    def setUp(self):
        self.corpus = tempfile.mkdtemp(prefix='b2c-drop')
        os.makedirs(os.path.join(self.corpus, "index", "links"))
        os.makedirs(os.path.join(self.corpus, "index", "manifest"))
        form = {"canonical": "memory",
                "books": [{"book": "A",
                             "label": "memory",
                             "use": "the text"}]}
        with open(os.path.join(self.corpus, "index", "links",
                               "forms.jsonl"), "w",
                  encoding="utf-8") as fh:
            fh.write(json.dumps(form) + chr(10))
        configure_library(self)
        self.judge = judge_forms.Judge

    def tearDown(self):
        judge_forms.Judge = self.judge
        shutil.rmtree(self.corpus, ignore_errors=True)

    def test_the_build_fails_when_a_form_is_dropped(self):
        judge_forms.Judge = AnsweringJudge
        out = io.StringIO()
        with redirect_stdout(out):
            with self.assertRaises(SystemExit) as caught:
                judge_forms.main(["--corpus-root", self.corpus])
        self.assertIn("the manifest is missing", str(caught.exception))
        self.assertIn("memory", str(caught.exception))
