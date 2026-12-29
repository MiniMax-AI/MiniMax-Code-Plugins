"""The upload pipeline: its rules, and the faults it has to catch.

Two kinds of test here.  The first is arithmetic: the corrections the
policy makes, the cache that stops the same question being paid for twice,
the lock that stops two runs interleaving.  The second is the tester that
tests the tester: a fault planted in the corpus must be caught.
"""
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import pipeline  # noqa: E402


class TestArithmetic(unittest.TestCase):
    def test_the_wilson_bound_of_a_rate(self):
        self.assertAlmostEqual(pipeline.wilson(100, 100), 0.963, places=3)
        self.assertAlmostEqual(pipeline.wilson(0, 100), 0.0, places=3)
        self.assertEqual(pipeline.wilson(5, 0), 0.0)

    def test_a_judge_that_accepts_wrong_pictures_makes_a_tier_look_better(self):
        corrected = pipeline.rogan_gladen(0.95, 0.80, 1.00)
        self.assertLess(corrected, 0.95)

    def test_a_perfect_judge_leaves_the_rate_alone(self):
        self.assertAlmostEqual(pipeline.rogan_gladen(0.93, 1.0, 1.0), 0.93, places=6)

    def test_the_hash_of_a_thing_does_not_depend_on_its_order(self):
        self.assertEqual(pipeline.hash_of({"a": 1, "b": 2}),
                         pipeline.hash_of({"b": 2, "a": 1}))
        self.assertNotEqual(pipeline.hash_of({"a": 1}),
                            pipeline.hash_of({"a": 2}))


class TestTheLedger(unittest.TestCase):
    def test_the_ledger_charges_for_what_was_asked(self):
        ledger = pipeline.Ledger({"m": {"in": 0.001, "out": 0.01}})
        ledger.add("m", 1000, 100)
        self.assertAlmostEqual(ledger.usd(), 0.001 * 1000 + 0.01 * 100)
        self.assertEqual(ledger.calls, 1)

    def test_a_failed_call_is_counted_as_a_failure(self):
        ledger = pipeline.Ledger({})
        ledger.failed += 1
        self.assertEqual(ledger.summary()["failed"], 1)


class TestTheErrorHandling(unittest.TestCase):
    def test_a_rate_limit_is_worth_waiting_for(self):
        error = Exception("429 Too Many Requests")
        error.code = 429
        self.assertEqual(pipeline.classify_error(error), "rate")

    def test_a_wrong_request_is_not_worth_trying_again(self):
        error = Exception("400 Bad Request")
        error.code = 400
        self.assertEqual(pipeline.classify_error(error), "fatal")

    def test_a_server_error_is_worth_trying_again(self):
        error = Exception("503")
        error.code = 503
        self.assertEqual(pipeline.classify_error(error), "server")

    def test_the_wait_grows_and_is_capped(self):
        first = pipeline.backoff_delay(1, 2.0, 60.0)
        later = pipeline.backoff_delay(5, 2.0, 60.0)
        self.assertTrue(0 < first <= 2.0)
        self.assertTrue(later <= 60.0)


class TestTheCache(unittest.TestCase):
    def test_the_same_question_is_asked_once(self):
        from book2corpus import judge
        work = tempfile.mkdtemp(prefix="pipeline-cache-")
        try:
            picture = os.path.join(work, "one.png")
            with open(picture, "wb") as fh:
                fh.write(b"not really a picture")
            cache_path = os.path.join(work, "cache.jsonl")
            settings = {"model": "m", "fallback_model": "f", "workers": 1}
            first = judge.Judge(settings, pipeline.Ledger({}),
                               pipeline.CircuitBreaker(settings), cache_path)
            key = judge.Judge.pair_key(picture, "a caption", "a description",
                                       "diagram", "m", "prompt-hash")
            first.remember(key, {"key": key, "verdict": "match"})
            second = judge.Judge(settings, pipeline.Ledger({}),
                                pipeline.CircuitBreaker(settings), cache_path)
            self.assertIsNotNone(second.cached(key))
            self.assertEqual(second.cached(key)["verdict"], "match")
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def test_the_same_picture_under_two_names_is_one_question(self):
        from book2corpus import judge
        work = tempfile.mkdtemp(prefix="pipeline-cache-")
        try:
            first = os.path.join(work, "one.png")
            second = os.path.join(work, "two.png")
            for path in (first, second):
                with open(path, "wb") as fh:
                    fh.write(b"the same picture")
            left = judge.Judge.pair_key(first, "c", "d", "k", "m", "p")
            right = judge.Judge.pair_key(second, "c", "d", "k", "m", "p")
            self.assertEqual(left, right)
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def test_a_different_picture_is_a_different_question(self):
        from book2corpus import judge
        work = tempfile.mkdtemp(prefix="pipeline-cache-")
        try:
            first = os.path.join(work, "one.png")
            second = os.path.join(work, "two.png")
            with open(first, "wb") as fh:
                fh.write(b"one picture")
            with open(second, "wb") as fh:
                fh.write(b"another picture")
            left = judge.Judge.pair_key(first, "c", "d", "k", "m", "p")
            right = judge.Judge.pair_key(second, "c", "d", "k", "m", "p")
            self.assertNotEqual(left, right)
            other = judge.Judge.pair_key(first, "c", "different", "k", "m", "p")
            self.assertNotEqual(left, other)
        finally:
            shutil.rmtree(work, ignore_errors=True)


class TestTheLock(unittest.TestCase):
    def test_two_runs_cannot_interleave(self):
        work = tempfile.mkdtemp(prefix="pipeline-lock-")
        path = os.path.join(work, "lock")
        try:
            with pipeline.Lock(path):
                self.assertTrue(os.path.exists(path))
                with self.assertRaises(RuntimeError):
                    with pipeline.Lock(path):
                        pass
            self.assertFalse(os.path.exists(path))
        finally:
            shutil.rmtree(work, ignore_errors=True)


class TestTheManifest(unittest.TestCase):
    def test_a_stage_is_redone_only_when_its_inputs_move(self):
        work = tempfile.mkdtemp(prefix="pipeline-manifest-")
        try:
            manifest = pipeline.Manifest(os.path.join(work, "manifest.jsonl"))
            manifest.write({"stage": "build", "book": "Test", "status": "ok",
                            "input_hashes": {"a": "1"}})
            last = manifest.last("build", "Test")
            self.assertEqual(last["input_hashes"], {"a": "1"})
            self.assertIsNone(manifest.last("gate", "Test"))
        finally:
            shutil.rmtree(work, ignore_errors=True)


class TestTheHandOver(unittest.TestCase):
    def test_an_item_says_what_was_done_and_how_to_change_it(self):
        work = tempfile.mkdtemp(prefix="pipeline-hand-")
        try:
            hand = pipeline.Hand(work)
            hand.add("integrity_fail", "Test", None, "the error rate is 0.4",
                     "the book shows no text-only picture",
                     ["leave it closed", "judge it again"],
                     "python3 scripts/pipeline.py run --book Test")
            hand.write("the model says: leave it closed for now")
            with open(os.path.join(work, "handover.md"), encoding="utf-8") as fh:
                text = fh.read()
            self.assertIn("H-0001", text)
            self.assertIn("done by default", text)
            self.assertIn("python3 scripts/pipeline.py run", text)
            self.assertIn("The advice of the model", text)
        finally:
            shutil.rmtree(work, ignore_errors=True)


class TestTheSettings(unittest.TestCase):
    def test_the_held_out_set_is_pinned(self):
        settings = pipeline.Settings()
        if not os.path.exists(settings.heldout_path):
            self.skipTest("this library has no held-out set to pin")
        problem = settings.check_heldout()
        self.assertIsNone(problem, problem)

    def test_a_changed_held_out_set_stops_the_run(self):
        settings = pipeline.Settings()
        if not os.path.exists(settings.heldout_path):
            self.skipTest("this library has no held-out set to pin")
        settings.heldout_hash = "0" * 64
        problem = settings.check_heldout()
        self.assertIsNotNone(problem)


class TestThePolicyRules(unittest.TestCase):
    def test_a_tier_with_too_much_missing_data_stays_closed(self):
        import importlib.util
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                            "scripts", "make_policy.py")
        spec = importlib.util.spec_from_file_location("make_policy", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        books = {"Book": {"tiers": {"numbered": {"asked": 100, "answered": 50,
                                                 "right": 50, "wrong": 0,
                                                 "missing": 50}}}}
        settings = {"bar": 0.90, "integrity_limit": 0.15,
                    "min_audit_pairs": 10, "missing_sample_limit": 0.10,
                    "second_look_bar": 0.975}
        gate = module.integrity(books, settings)
        decisions = module.tier_decisions(books, list(gate), settings)
        self.assertFalse(decisions["numbered"]["shows_picture"])
        self.assertIn("never came back", decisions["numbered"]["reason"])

    def test_a_tier_that_clears_the_bar_shows_pictures(self):
        import importlib.util
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                            "scripts", "make_policy.py")
        spec = importlib.util.spec_from_file_location("make_policy2", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        books = {"Book": {"tiers": {"numbered": {"asked": 200, "answered": 200,
                                                 "right": 196, "wrong": 4,
                                                 "missing": 0}}}}
        settings = {"bar": 0.90, "integrity_limit": 0.15,
                    "min_audit_pairs": 10, "missing_sample_limit": 0.10,
                    "second_look_bar": 0.975}
        gate = module.integrity(books, settings)
        decisions = module.tier_decisions(books, list(gate), settings)
        self.assertTrue(decisions["numbered"]["shows_picture"])


class TestPluginPackage(unittest.TestCase):
    """Check the packaged entry points in a fresh library, without model calls."""

    plugin = Path(__file__).resolve().parents[2]

    def test_paid_stages_require_explicit_library_budgets_before_client_setup(self):
        from scripts import judge_forms, make_terms

        stages = [(judge_forms, [], "link"), (make_terms, [], "terms"),
                  (make_terms, ["--pass2"], "prose")]
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work) / "settings"
            folder.mkdir()
            path = folder / "pipeline.json"
            template = self.plugin / "pipeline/settings/pipeline.json"
            for script, flags, name in stages:
                for key, value in (("cap_usd", None), ("cap_usd", 0),
                                   ("cap_usd", -1), ("cap_usd", "NaN"),
                                   ("preflight_usd", None), ("preflight_usd", 0),
                                   ("total", None), ("total", 0), ("root", "elsewhere")):
                    with self.subTest(stage=name, key=key, value=value):
                        cfg = json.loads(template.read_text(encoding="utf-8"))
                        cfg["corpus_root"] = work if key != "root" else value
                        section = cfg["money"] if key == "total" else cfg["index"]
                        field = "cap_usd" if key == "total" else name + "_" + key
                        if value is None:
                            del section[field]
                        elif key != "root":
                            section[field] = value
                        path.write_text(json.dumps(cfg), encoding="utf-8")
                        with mock.patch.dict(os.environ, {"B2C_SETTINGS": str(path)}), \
                                mock.patch.object(script, "Judge", side_effect=AssertionError(
                                    "client created before budget check")), \
                                redirect_stdout(io.StringIO()) as output:
                            code = script.main(["--corpus-root", work, *flags])
                        self.assertEqual(code, 2)
                        self.assertIn("REFUSED", output.getvalue())

    def test_example_does_not_replace_an_existing_directory(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work) / "existing"
            folder.mkdir()
            marker = folder / "keep.txt"
            marker.write_text("keep", encoding="utf-8")
            result = subprocess.run(["bash", "examples/build-example.sh", str(folder)],
                                    cwd=self.plugin, capture_output=True, timeout=90)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(marker.read_text(encoding="utf-8"), "keep")

    def test_fresh_build_and_all_server_gates(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work).resolve() / 'New "coffee" library'
            example = subprocess.run(["bash", "examples/build-example.sh", str(root)],
                                     cwd=self.plugin, capture_output=True, text=True, timeout=90)
            self.assertEqual(example.returncode, 0, example.stdout + example.stderr)
            self.assertNotIn("FAILED:", example.stdout)
            settings = json.loads((root / "settings/pipeline.json").read_text(encoding="utf-8"))
            self.assertEqual(settings["corpus_root"], str(root))
            self.assertEqual(settings["library"], str(root))
            self.assertEqual(settings["tool_root"], str(self.plugin / "pipeline"))
            queries = []
            for gate in ("inventory", "answers", "readers", "traces", "invalid"):
                queries.append(json.dumps({
                    "jsonrpc": "2.0", "id": gate, "method": "tools/call",
                    "params": {"name": "library_gates",
                               "arguments": {"corpus_root": str(root), "gate": gate}},
                }))
            server = subprocess.run([sys.executable, "server.py"], cwd=self.plugin,
                                    input=chr(10).join(queries) + chr(10), text=True,
                                    capture_output=True, check=True, timeout=60)
            replies = [json.loads(line) for line in server.stdout.splitlines()]
            self.assertEqual([reply["id"] for reply in replies],
                             ["inventory", "answers", "readers", "traces", "invalid"])
            for reply in replies[:-1]:
                result = reply["result"]
                self.assertFalse(result["isError"], result)
                data = json.loads(result["content"][0]["text"])
                self.assertEqual(data["verdict"], "passed", data)
            self.assertTrue(replies[-1]["result"]["isError"])


def main():
    """Run the tests and say what was found."""
    result = unittest.main(module=__name__, argv=["pipeline"], exit=False)
    return 0 if result.result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())
