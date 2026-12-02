import os
import sys
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus.judge import Judge  # noqa: E402
from book2corpus.pipeline import CircuitBreaker, Ledger  # noqa: E402

PRICES = {"gemini-4-argon": {"in": 4e-06, "out": 2e-05}}


class TheRouteNamesTheDoor(unittest.TestCase):
    """A route names the door as well as the models the door may carry.

    A route that says gemini is asked through the Gemini API, and a route
    that says antigravity is asked through the CLI.  The judge that sent
    every route to the CLI answered a question the door could not carry,
    and the call came back a refusal instead of an answer.
    """

    def test_the_gemini_route_asks_the_api(self):
        settings = {"route": "gemini", "model": "gemini-4-argon",
                    "attempts": 1, "workers": 1}
        judge = Judge(settings, Ledger(PRICES), CircuitBreaker(settings))
        with mock.patch.object(Judge, "_gemini_text",
                               return_value=("{\"groups\": [[\"B\"]]}",
                                             10, 5)) as api:
            with mock.patch.object(Judge, "_antigravity",
                                   side_effect=AssertionError(
                                       "the CLI must not be asked")):
                answer = judge.text("the question", "the-key",
                                    parse=lambda text: {"groups": [["B"]]})
        self.assertTrue(api.called)
        self.assertIsInstance(answer, dict)

    def test_the_antigravity_route_asks_the_cli(self):
        settings = {"route": "antigravity", "model": "claude-sonnet-5-5",
                    "attempts": 1, "workers": 1}
        prices = {"claude-sonnet-5-5": {"in": 3e-06, "out": 1.5e-05}}
        judge = Judge(settings, Ledger(prices), CircuitBreaker(settings))
        with mock.patch.object(Judge, "_antigravity",
                               return_value=("{\"groups\": [[\"B\"]]}",
                                             10, 5)) as cli:
            with mock.patch.object(Judge, "_gemini_text",
                                   side_effect=AssertionError(
                                       "the API must not be asked")):
                judge.text("the question", "the-key",
                           parse=lambda text: {"groups": [["B"]]})
        self.assertTrue(cli.called)


if __name__ == "__main__":
    unittest.main()