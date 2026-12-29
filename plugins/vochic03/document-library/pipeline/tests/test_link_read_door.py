import json
import os
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

import link_read  # noqa: E402

ROWS = [{"id": "r001", "canonical": "memory",
         "books": [{"book": "B", "title": "Book B", "label": "memory",
                    "passage": "The memory of the day."}]},
        {"id": "r002", "canonical": "memory",
         "books": [{"book": "C", "title": "Book C", "label": "memory",
                    "passage": "A memory of the day."}]}]


class DoorHandlingTest(unittest.TestCase):
    """The door the reader is asked through, and what it answers.

    The CLI answers with an envelope and the answer inside it; the API
    answers with the answer itself.  A reader that opens the envelope
    with a file reader reads nothing, and reads a refusal as if it were
    the answer: every turn of the CLI was voided that way.
    """

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="link-read-door-")
        self.packets = os.path.join(self.root, "packets")
        self.out = os.path.join(self.root, "out")
        folder = os.path.join(self.packets, "narrow")
        os.makedirs(folder)
        path = os.path.join(folder, "batch 01 of 01.jsonl")
        with open(path, "w", encoding="utf-8") as fh:
            for row in ROWS:
                fh.write(json.dumps(row) + chr(10))
        self.saved = link_read.call_agy

    def tearDown(self):
        link_read.call_agy = self.saved
        shutil.rmtree(self.root, ignore_errors=True)

    def run_job(self, out_text, err_text=""):
        def fake(model, prompt, timeout):
            audit = {"the_log_bytes": 0,
                     "the_log_touched_the_corpus": False,
                     "the_files_left": [],
                     "the_state_the_cli_left": []}
            return 0, out_text, err_text, 1.0, audit
        link_read.call_agy = fake
        return link_read.main(["run", "--packets", self.packets,
                                "--out", self.out,
                                "--model", "gemini-4-carbon-high",
                                "--door", "agy", "--stage", "narrow",
                                "--workers", "1"])

    def verdicts(self):
        return os.path.join(self.out, "narrow", "verdicts batch 01 of 01.jsonl")

    def test_a_good_turn_is_read(self):
        answer = json.dumps({"r001": {"groups": [["B"]], "unplaced": []},
                             "r002": {"groups": [["C"]], "unplaced": []}})
        envelope = json.dumps({"status": "SUCCESS", "response": answer})
        code = self.run_job(envelope)
        self.assertEqual(code, 0)
        self.assertTrue(os.path.exists(self.verdicts()))
        rows = link_read.read_jsonl(self.verdicts())
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0].get("groups"), [["B"]])

    def test_a_refusal_stops_the_run(self):
        envelope = json.dumps({"status": "ERROR", "response": "",
                               "error": "Individual quota reached. Resets in 4m50s."})
        code = self.run_job(envelope, "AGY_ERROR: RESOURCE_EXHAUSTED (code 429)")
        self.assertEqual(code, 2)
        self.assertFalse(os.path.exists(self.verdicts()))

    def test_a_refusal_is_not_read_as_an_answer(self):
        envelope = json.dumps({"status": "ERROR", "response": "",
                               "error": "Individual quota reached."})
        self.run_job(envelope)
        self.assertFalse(os.path.exists(self.verdicts()))


class QuotaSignalTest(unittest.TestCase):
    def test_a_refusal_is_recognised(self):
        self.assertTrue(link_read.quota_signal(
            "Individual quota reached. Please upgrade your subscription."))
        self.assertTrue(link_read.quota_signal(
            "RESOURCE_EXHAUSTED (code 429): Individual quota reached."))
        self.assertTrue(link_read.quota_signal("", "429 Too Many Requests"))

    def test_a_configuration_is_not_a_refusal(self):
        self.assertFalse(link_read.quota_signal(
            "cli_setting_manager: the quota of the model is read"))
        self.assertFalse(link_read.quota_signal(""))
        self.assertFalse(link_read.quota_signal(None))

    def test_the_envelope_of_a_turn_is_parsed(self):
        text = json.dumps({"status": "SUCCESS", "response": "{}",
                           "error": ""})
        envelope = link_read.parse_json(text, None)
        self.assertEqual(envelope.get("status"), "SUCCESS")
        self.assertFalse(link_read.quota_signal(str(envelope.get("error") or "")))
        self.assertIsNone(link_read.parse_json("not json at all", None))


if __name__ == "__main__":
    unittest.main()