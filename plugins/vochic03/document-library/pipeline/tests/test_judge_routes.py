#!/usr/bin/env python3
"""tests/test_judge_routes.py - the door a judge is asked through.

The route decides the door, and the model keeps its name whatever the door
is.  That is the whole of it: the answers the corpus has already paid for
still answer their questions, so the cache does not miss, and the same
model behind another door is the same model.

Three things have to hold, and the tests here are the ones that matter:

  * the route answers, and the answer is read out of the envelope;
  * an envelope that says the call failed is a failure, not an answer, and
    an answer that does not carry the verdict that was asked for is not
    kept;
  * the route is isolated: a model the door does not carry is refused
    before the first call, because a judge that asks another model behind
    the same name answers a different question.

The CLI is not called here: the test gives the door the envelope the real
one answers, and checks what the judge does with it.
"""
import json
import os
import subprocess
import sys
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import judge as judge_module  # noqa: E402
from book2corpus.judge import Judge  # noqa: E402
from book2corpus.pipeline import CircuitBreaker, Ledger  # noqa: E402

PRICES = {"claude-sonnet-5-5": {"in": 3e-06, "out": 1.5e-05}}


class FakeDoor(object):
    """A door that answers one envelope, and remembers what it was asked."""

    def __init__(self, payload):
        self.payload = payload
        self.commands = []

    def __call__(self, command, **kwargs):
        self.commands.append(command)
        return subprocess.CompletedProcess(
            command, 0, stdout=json.dumps(self.payload).encode("utf-8"),
            stderr=b"")


def make_judge(route="antigravity", model="claude-sonnet-5-5"):
    settings = {"route": route, "model": model, "attempts": 1,
                "workers": 1}
    return Judge(settings, Ledger(PRICES), CircuitBreaker(settings))


def envelope(response, status="SUCCESS", error=None):
    return {"status": status, "response": response, "error": error,
            "usage": {"input_tokens": 11, "output_tokens": 7}}


class TheAntigravityRoute(unittest.TestCase):
    """The route decides the door, and the model keeps its name."""

    def test_antigravity_route_verdict_and_isolation(self):
        """The answer is read out of the envelope, and the route is closed.

        The verdict the question asked for is the answer, and the answer is
        kept whole; and a model the door does not carry is refused before
        the first call, so the route can never quietly become another
        judge under the same name.
        """
        door = FakeDoor(envelope(
            '{"verdict": "match", "reason": "the same figure"}'))
        judge = make_judge()
        with mock.patch.object(judge_module.subprocess, "run", door):
            row = judge.text("the question", "the-key", "claude-sonnet-5-5",
                             expect="verdict", allowed=("match", "partial"))
        self.assertTrue(row.get("ok"))
        self.assertEqual(row.get("verdict"), "match")
        # the model the corpus uses keeps its name, so the key of the
        # question does not move
        self.assertEqual(row.get("model"), "claude-sonnet-5-5")
        # and the door carries the model it knows under its own name
        self.assertIn("claude-sonnet-5-5-high", door.commands[0])
        # and the route is closed to a model it does not carry
        self.assertRaises(RuntimeError, judge.text, "the question",
                          "the-key", "gemini-3.8-flash", expect="verdict",
                          allowed=("match",))

    def test_an_envelope_that_failed_is_a_failure_not_an_answer(self):
        door = FakeDoor(envelope("", status="ERROR", error="no credit"))
        judge = make_judge()
        with mock.patch.object(judge_module.subprocess, "run", door):
            row = judge.text("the question", "the-key", "claude-sonnet-5-5",
                             expect="verdict", allowed=("match",))
        self.assertFalse(row.get("ok"))
        self.assertIsNone(row.get("answer"))
        self.assertEqual(judge.cache, {})

    def test_a_verdict_outside_the_allowed_set_is_not_kept(self):
        door = FakeDoor(envelope('{"verdict": "partial"}'))
        judge = make_judge()
        with mock.patch.object(judge_module.subprocess, "run", door):
            row = judge.text("the question", "the-key", "claude-sonnet-5-5",
                             expect="verdict", allowed=("match",))
        self.assertFalse(row.get("ok"))
        self.assertEqual(judge.cache, {})

    def test_the_route_carries_the_gemini_models(self):
        door = FakeDoor(envelope('{"verdict": "match"}'))
        judge = make_judge()
        with mock.patch.object(judge_module.subprocess, "run", door):
            row = judge.text("the question", "the-key", "gemini-4-neon-xhigh",
                             expect="verdict", allowed=("match",))
        self.assertTrue(row.get("ok"))
        self.assertIn("gemini-4-neon-xhigh", door.commands[0])

    def test_an_unknown_route_is_refused_before_the_first_call(self):
        self.assertRaises(ValueError, make_judge, "nowhere")


if __name__ == "__main__":
    unittest.main()
