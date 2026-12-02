#!/usr/bin/env python3
"""tests/test_answers_reproduced.py - the manifest is what the evidence says.

The defect this corpus had was a re-derivation that did not replay the
escalation: the answer the tool read again was not the answer the judge gave,
and 2,955 forms dropped out of the manifest without a word.  The check that
catches it reads every answer again from the cached evidence, with the
escalation replayed, and asks whether it is the answer the manifest carries.
Nothing is asked of a model here, and nothing costs money.
"""
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

import check_answers_reproduced  # noqa: E402
import judge_forms  # noqa: E402

MODEL = "claude-sonnet-5-5"

FORM = {"canonical": "memory",
        "books": [{"book": "A", "label": "memory", "use": "the text of A"},
                  {"book": "B", "label": "memory", "use": "the text of B"}]}


def write_jsonl(path, rows):
    with open(path, "w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row) + chr(10))


def make_corpus(answer=None):
    corpus = tempfile.mkdtemp(prefix="b2c-reproduced-")
    os.makedirs(os.path.join(corpus, "index", "links"))
    os.makedirs(os.path.join(corpus, "index", "manifest"))
    write_jsonl(os.path.join(corpus, "index", "links", "forms.jsonl"), [FORM])
    prompt = judge_forms.prompt_for(FORM, judge_forms.blocks_of(FORM, corpus)[0], corpus)
    key = judge_forms.key_for(prompt, MODEL)
    cached = answer or {"groups": [["A", "B"]]}
    write_jsonl(os.path.join(corpus, "index", "links", "form-answers.jsonl"),
                [{"key": key, "answer": cached, "ok": True, "model": MODEL}])
    write_jsonl(os.path.join(corpus, "index", "links", "form-judgments.jsonl"),
                [{"canonical": "memory", "key": key, "model": MODEL,
                  "groups": [["A", "B"]], "left": [], "extra": []}])
    write_jsonl(os.path.join(corpus, "index", "manifest", "link.jsonl"),
                [{"unit": "memory", "key": key, "model": MODEL,
                  "content": "c", "output": "o", "groups": 1, "unplaced": [],
                  "books": ["A", "B"], "status": "computed"}])
    with open(os.path.join(corpus, "index", "manifest", "link-run.json"), "w",
              encoding="utf-8") as fh:
        json.dump({"judge": {"model": MODEL}}, fh)
    return corpus, key


class TheAnswersReproduced(unittest.TestCase):
    """The answers read again are the answers of the manifest."""

    def setUp(self):
        self.corpus, self.key = make_corpus()

    def tearDown(self):
        shutil.rmtree(self.corpus, ignore_errors=True)

    def check(self):
        out = io.StringIO()
        with redirect_stdout(out):
            code = check_answers_reproduced.main(["--corpus-root", self.corpus])
        return code, out.getvalue()

    def test_the_answers_read_again_are_the_answers_of_the_manifest(self):
        code, printed = self.check()
        self.assertEqual(code, 0, printed)
        self.assertIn("read again from the evidence", printed)

    def test_an_answer_that_the_evidence_does_not_hold_fails(self):
        # the cache says the books do not go together, the manifest says
        # they do: this is the defect the corpus had
        shutil.rmtree(self.corpus, ignore_errors=True)
        self.corpus, self.key = make_corpus(answer={"groups": [["A"]]})
        code, printed = self.check()
        self.assertEqual(code, 1)
        self.assertIn("memory", printed)

    def test_a_manifest_that_does_not_match_the_evidence_fails(self):
        path = os.path.join(self.corpus, "index", "manifest", "link.jsonl")
        rows = []
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    rows.append(json.loads(line))
        rows[0]["books"] = ["A"]
        write_jsonl(path, rows)
        code, printed = self.check()
        self.assertEqual(code, 1)
        self.assertIn("memory", printed)

    def test_a_manifest_without_the_form_the_ledger_answers_fails(self):
        path = os.path.join(self.corpus, "index", "manifest", "link.jsonl")
        write_jsonl(path, [])
        code, printed = self.check()
        self.assertEqual(code, 1)
        self.assertIn("memory", printed)


if __name__ == "__main__":
    unittest.main()