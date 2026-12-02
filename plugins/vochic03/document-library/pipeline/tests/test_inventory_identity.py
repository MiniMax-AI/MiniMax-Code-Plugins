#!/usr/bin/env python3
"""tests/test_inventory_identity.py - a lost row must break the build.

The inventory carries identities, and the last six of them are the ones the
corpus must hold and that no README may excuse.  They are counted against
the sources and not against the manifest: the terms of the books and the
ledger of the judge, and the books the corpus is made of.  A check built on
the manifest cannot see a row the manifest has lost, and the corpus lost 2,955
forms once, with every identity built on the manifest holding.

The build fails when one of them does not hold, and the gate does not excuse
a broken corpus either: a README that names the gap does not make it whole.
"""
import hashlib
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

import build_inventory  # noqa: E402
import check_inventory  # noqa: E402

SEVENTH = "the books grouped, the books unplaced and the books unanswered are the books of every form"
COVERAGE = "every form of the corpus has exactly one row in the manifest"
ANCHORS = "the forms of the corpus are the names the books share"
CONCEPTS = "the concepts are the groups of the last answer to every form"
ANSWERS = "the answers of the manifest are the answers of the ledger"
BOOKS = "the books of the corpus are the books of the terms and of the terms manifest"
EVIDENCE = "the evidence of the corpus is the evidence of the run"
MODEL = "claude-sonnet-5-5"

# the six identities the tool says the corpus must hold, written out here so
# that the list cannot shrink without a test failing
QUESTION = "the question the corpus asks is the question the rule registers"
REQUIRED = (SEVENTH, COVERAGE, ANCHORS, CONCEPTS, ANSWERS, QUESTION, BOOKS, EVIDENCE)

FORMS = [{"canonical": "memory",
           "books": [{"book": "A", "label": "memory", "use": "the text"},
                     {"book": "B", "label": "memory", "use": "the text"}]},
          {"canonical": "justice",
           "books": [{"book": "A", "label": "justice", "use": "the text"},
                     {"book": "C", "label": "justice", "use": "the text"}]}]

MANIFEST = [{"unit": "memory", "key": "k-memory", "books": ["A", "B"],
              "unplaced": []},
             {"unit": "justice", "key": "k-justice", "books": ["A"],
              "unplaced": ["C"]}]

LEDGER = [{"canonical": "memory", "key": "k-memory", "model": MODEL,
            "groups": [["A", "B"]], "left": [], "extra": []},
           {"canonical": "justice", "key": "k-justice", "model": MODEL,
            "groups": [["A"]], "left": ["C"], "extra": []}]

CONCEPT_ROWS = [{"concept_id": "c:0000000000000000",
                  "members": ["A|memory", "B|memory"], "size": 2}]

TERMS = {"A": ["memory", "justice"], "B": ["memory"], "C": ["justice"]}


def write_jsonl(path, rows):
    with open(path, "w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row) + chr(10))


def sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def make_corpus():
    corpus = tempfile.mkdtemp(prefix="b2c-identity-")
    for name in ("links", "manifest", "terms", "occurrences", "admission", "gold"):
        os.makedirs(os.path.join(corpus, "index", name))
    write_jsonl(os.path.join(corpus, "index", "links", "held-back.jsonl"), [])
    write_jsonl(os.path.join(corpus, "index", "gold", "exceptions.jsonl"), [])
    for book in TERMS:
        os.makedirs(os.path.join(corpus, book))
        write_jsonl(os.path.join(corpus, book, "paragraphs.jsonl"), [])
    write_jsonl(os.path.join(corpus, "index", "links", "forms.jsonl"), FORMS)
    write_jsonl(os.path.join(corpus, "index", "manifest", "link.jsonl"), MANIFEST)
    write_jsonl(os.path.join(corpus, "index", "links",
                            "form-judgments.jsonl"), LEDGER)
    write_jsonl(os.path.join(corpus, "index", "concepts.jsonl"), CONCEPT_ROWS)
    write_jsonl(os.path.join(corpus, "index", "manifest", "terms.jsonl"),
                [{"unit": book + "/01 chapter.md", "terms": len(names),
                  "key": "t-" + book} for book, names in sorted(TERMS.items())])
    write_jsonl(os.path.join(corpus, "index", "links", "form-answers.jsonl"),
                [{"key": "k-memory", "answer": {"groups": [["A", "B"]]},
                  "ok": True, "model": MODEL}])
    evidence = {}
    for name, path in (("cache", "index/links/form-answers.jsonl"),
                       ("ledger", "index/links/form-judgments.jsonl"),
                       ("forms", "index/links/forms.jsonl")):
        evidence[name] = {"path": path,
                          "sha256": sha256_of(os.path.join(corpus, path))}
    with open(os.path.join(corpus, "index", "manifest", "link-run.json"), "w",
              encoding="utf-8") as fh:
        json.dump({"judge": {"model": MODEL}, "evidence": evidence}, fh)
    for book, names in TERMS.items():
        rows = [{"canonical": name, "term_id": book + ":" + name} for name in names]
        write_jsonl(os.path.join(corpus, "index", "terms", book + ".jsonl"), rows)
        write_jsonl(os.path.join(corpus, "index", "occurrences", book + ".jsonl"), rows)
    replay = {"unique_names": 2, "tiers": {"admit": 2},
              "per_book": {"A": {"names": 2}},
              "gold_terms": 0, "gold_admitted_by_the_new_rules": 0,
              "gold_held_for_a_person": 0, "gold_rejected_by_the_new_rules": 0}
    with open(os.path.join(corpus, "index", "admission", "replay.json"), "w",
              encoding="utf-8") as fh:
        json.dump(replay, fh)
    return corpus


def write_readme(corpus, inventory):
    lines = ["<!-- inventory:start -->",
             "| What the corpus holds | How many |",
             "| --- | --- |"]
    for label, key in check_inventory.LABELS:
        lines.append("| " + label + " | " + str(inventory["totals"].get(key)) + " |")
    gaps = inventory.get("gaps") or []
    if gaps:
        lines.append("| gaps | " + "; ".join(gap["name"] for gap in gaps) + " |")
    else:
        lines.append("| gaps | none |")
    lines.append("")
    lines.append("The identities that must hold, and that hold:")
    lines.append("")
    for item in inventory.get("identities") or []:
        if item.get("state") == "not_built":
            lines.append("* " + item["name"] + ": not built yet.")
            continue
        lines.append("* " + item["name"] + ": " + str(item["left"])
                     + " is " + str(item["right"]) + ".")
    lines.append("<!-- inventory:end -->")
    with open(os.path.join(corpus, "README.md"), "w", encoding="utf-8") as fh:
        fh.write(chr(10).join(lines) + chr(10))


class TheInventoryIdentity(unittest.TestCase):
    """The identity holds, and a lost row breaks the build."""

    def setUp(self):
        self.corpus = make_corpus()

    def tearDown(self):
        shutil.rmtree(self.corpus, ignore_errors=True)

    def build(self):
        out = io.StringIO()
        with redirect_stdout(out):
            code = build_inventory.main(["--corpus-root", self.corpus,
                                         "--out", os.path.join(self.corpus,
                                                             "inventory.json")])
        return code, out.getvalue()

    def inventory(self):
        path = os.path.join(self.corpus, "inventory.json")
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)

    def identity(self, inventory, name):
        for item in inventory["identities"]:
            if item["name"] == name:
                return item
        return None

    def path(self, *parts):
        return os.path.join(self.corpus, *parts)

    def manifest(self):
        with open(self.path("index", "manifest", "link.jsonl"),
                  encoding="utf-8") as fh:
            return [json.loads(line) for line in fh if line.strip()]

    def write_manifest(self, rows):
        write_jsonl(self.path("index", "manifest", "link.jsonl"), rows)

    def ledger(self):
        with open(self.path("index", "links", "form-judgments.jsonl"),
                  encoding="utf-8") as fh:
            return [json.loads(line) for line in fh if line.strip()]

    def write_ledger(self, rows):
        write_jsonl(self.path("index", "links", "form-judgments.jsonl"), rows)

    def drop_a_form(self):
        self.write_manifest([row for row in self.manifest()
                             if row["unit"] != "justice"])

    def test_the_intact_corpus_holds(self):
        code, printed = self.build()
        self.assertEqual(code, 0, printed)
        inventory = self.inventory()
        for name in build_inventory.REQUIRED_IDENTITIES:
            self.assertTrue(self.identity(inventory, name)["holds"], name)

    def test_the_required_identities_are_the_six_the_tool_says(self):
        self.assertEqual(tuple(build_inventory.REQUIRED_IDENTITIES), REQUIRED)

    def test_a_book_the_judge_never_named_is_counted_as_unanswered(self):
        # the form was asked again and the judge still did not name the
        # book: it is not unplaced, because unplaced is a book whose
        # passage gives no sense, and it is a third state, and the
        # identity counts it
        rows = self.manifest()
        for row in rows:
            if row["unit"] == "justice":
                row["unplaced"] = []
                row["unanswered"] = ["C"]
        self.write_manifest(rows)
        code, printed = self.build()
        self.assertEqual(code, 0, printed)
        seventh = self.identity(self.inventory(), SEVENTH)
        self.assertTrue(seventh["holds"])
        self.assertEqual(seventh["books_unanswered"], 1)
        self.assertEqual(seventh["books_grouped_and_unplaced"], 3)
        self.assertEqual(seventh["books_of_every_form"], 4)

    def test_the_right_side_is_the_source_and_not_the_manifest(self):
        code, printed = self.build()
        seventh = self.identity(self.inventory(), SEVENTH)
        self.assertEqual(seventh["left"], 2)
        self.assertEqual(seventh["right"], 2)
        self.assertEqual(seventh["books_of_every_form"], 4)
        self.assertEqual(seventh["forms_in_the_corpus"], 2)
        self.assertEqual(seventh["forms_checked"], 2)

    def test_a_dropped_form_breaks_the_identity(self):
        self.drop_a_form()
        code, printed = self.build()
        self.assertEqual(code, 1)
        seventh = self.identity(self.inventory(), SEVENTH)
        self.assertFalse(seventh["holds"])
        self.assertEqual(seventh["left"], 1)
        self.assertEqual(seventh["right"], 2)

    def test_the_dropped_form_is_named(self):
        self.drop_a_form()
        code, printed = self.build()
        coverage = self.identity(self.inventory(), COVERAGE)
        self.assertFalse(coverage["holds"])
        self.assertEqual(coverage["forms_missing_from_the_manifest"], 1)
        self.assertEqual(coverage["missing_forms"], ["justice"])
        self.assertIn("justice", printed)

    def test_a_row_with_no_form_breaks_the_build(self):
        rows = self.manifest()
        rows.append({"unit": "phantom", "key": "k-phantom", "books": ["A"],
                     "unplaced": []})
        self.write_manifest(rows)
        code, printed = self.build()
        self.assertEqual(code, 1)
        coverage = self.identity(self.inventory(), COVERAGE)
        self.assertFalse(coverage["holds"])
        self.assertEqual(coverage["rows_with_no_form"], 1)
        self.assertEqual(coverage["rows_named"], ["phantom"])

    def test_a_row_that_is_twice_breaks_the_build(self):
        rows = self.manifest()
        rows.append(dict(rows[0]))
        self.write_manifest(rows)
        code, printed = self.build()
        self.assertEqual(code, 1)
        coverage = self.identity(self.inventory(), COVERAGE)
        self.assertFalse(coverage["holds"])
        self.assertEqual(coverage["duplicate_rows"], 1)

    def test_a_book_lost_by_one_form_and_gained_by_another_still_fails(self):
        # the totals are the same: one form loses a book and another gains
        # one, so a check that only added the books up would hold
        rows = [{"unit": "memory", "key": "k-memory", "books": ["A"],
                  "unplaced": []},
                {"unit": "justice", "key": "k-justice",
                 "books": ["A", "C", "D"], "unplaced": []}]
        self.write_manifest(rows)
        code, printed = self.build()
        self.assertEqual(code, 1)
        seventh = self.identity(self.inventory(), SEVENTH)
        self.assertFalse(seventh["holds"])
        self.assertEqual(seventh["forms_with_a_book_missing"], 1)
        self.assertEqual(seventh["forms_with_a_book_extra"], 1)

    def test_a_form_that_is_not_a_form_of_the_books_breaks_the_build(self):
        write_jsonl(self.path("index", "links", "forms.jsonl"), [FORMS[0]])
        code, printed = self.build()
        self.assertEqual(code, 1)
        anchors = self.identity(self.inventory(), ANCHORS)
        self.assertFalse(anchors["holds"])
        self.assertEqual(anchors["names_named"], ["justice"])

    def test_a_dropped_concept_breaks_the_build(self):
        write_jsonl(self.path("index", "concepts.jsonl"), [])
        code, printed = self.build()
        self.assertEqual(code, 1)
        concepts = self.identity(self.inventory(), CONCEPTS)
        self.assertFalse(concepts["holds"])
        self.assertEqual(concepts["groups_not_in_the_concepts"], 1)

    def test_a_lost_ledger_row_breaks_the_build(self):
        self.write_ledger([row for row in self.ledger()
                           if row["canonical"] != "memory"])
        code, printed = self.build()
        self.assertEqual(code, 1)
        answers = self.identity(self.inventory(), ANSWERS)
        self.assertFalse(answers["holds"])
        self.assertEqual(answers["answers_not_in_the_ledger"], 1)
        self.assertEqual(answers["forms_named"], ["memory"])

    def test_a_ledger_row_no_manifest_answer_points_to_breaks_the_build(self):
        # a row the ledger holds after the answer the manifest carries: the
        # manifest would no longer be the last answer for that form
        rows = self.ledger()
        later = dict(rows[0])
        later["key"] = "k-memory-later"
        rows.append(later)
        self.write_ledger(rows)
        code, printed = self.build()
        self.assertEqual(code, 1)
        answers = self.identity(self.inventory(), ANSWERS)
        self.assertFalse(answers["holds"])
        self.assertEqual(answers["answers_that_are_not_the_last"], 1)
        self.assertEqual(answers["forms_named"], ["memory"])

    def test_a_book_lost_from_the_folders_and_the_terms_breaks_the_build(self):
        # the terms manifest still names the book, so the corpus is short of
        # a book it says it has
        shutil.rmtree(self.path("C"), ignore_errors=True)
        os.remove(self.path("index", "terms", "C.jsonl"))
        code, printed = self.build()
        self.assertEqual(code, 1)
        books = self.identity(self.inventory(), BOOKS)
        self.assertFalse(books["holds"])
        self.assertEqual(books["books_in_the_manifest_without_a_book"], ["C"])

    def test_evidence_that_is_not_the_evidence_of_the_run_breaks_the_build(self):
        path = self.path("index", "links", "form-answers.jsonl")
        write_jsonl(path, [{"key": "k-memory", "answer": {"groups": [["A"]]},
                            "ok": True, "model": MODEL}])
        code, printed = self.build()
        self.assertEqual(code, 1)
        evidence = self.identity(self.inventory(), EVIDENCE)
        self.assertFalse(evidence["holds"])
        self.assertEqual(evidence["files_changed"],
                         ["index/links/form-answers.jsonl"])

    def test_a_ledger_that_is_not_the_ledger_of_the_run_breaks_the_build(self):
        rows = self.ledger()
        rows.append(dict(rows[0]))
        self.write_ledger(rows)
        code, printed = self.build()
        self.assertEqual(code, 1)
        evidence = self.identity(self.inventory(), EVIDENCE)
        self.assertFalse(evidence["holds"])
        self.assertIn("index/links/form-judgments.jsonl", evidence["files_changed"])

    def test_a_book_lost_from_the_corpus_breaks_the_gate(self):
        # the book is gone from the folders, from the terms and from the
        # terms manifest, and the README still names it: the gate fails on
        # the one account of the books that a build cannot rewrite
        code, printed = self.build()
        write_readme(self.corpus, self.inventory())
        with open(self.path("README.md"), "a", encoding="utf-8") as fh:
            fh.write(chr(10) + "| Folder | Book | Chapters | Pages |" + chr(10))
            for book in ("A", "B", "C"):
                fh.write("| " + book + " | the book | 1 | printed |" + chr(10))
        shutil.rmtree(self.path("C"), ignore_errors=True)
        os.remove(self.path("index", "terms", "C.jsonl"))
        os.remove(self.path("index", "occurrences", "C.jsonl"))
        code, printed = self.build()
        self.assertEqual(code, 1)
        books = self.identity(self.inventory(), BOOKS)
        self.assertIn("C", books["books_in_the_manifest_without_a_book"])
        self.assertFalse(books["holds"])
        out = io.StringIO()
        with redirect_stdout(out):
            gate = check_inventory.main(["--corpus-root", self.corpus])
        self.assertEqual(gate, 1)

    def test_the_gate_fails_when_the_readme_names_another_book(self):
        code, printed = self.build()
        write_readme(self.corpus, self.inventory())
        with open(self.path("README.md"), "a", encoding="utf-8") as fh:
            fh.write(chr(10) + "| Folder | Book | Chapters | Pages |" + chr(10))
            fh.write("| A | the first book | 1 | printed |" + chr(10))
            fh.write("| B | the second book | 1 | printed |" + chr(10))
        out = io.StringIO()
        with redirect_stdout(out):
            gate = check_inventory.main(["--corpus-root", self.corpus])
        self.assertEqual(gate, 1)
        self.assertIn("the books the README names", out.getvalue())

    def test_a_ledger_row_no_manifest_answer_points_to_breaks_the_build(self):
        # the ledger holds an answer for a form the manifest does not carry:
        # an answer that points at nothing is a lost form
        rows = self.ledger()
        stray = dict(rows[0])
        stray["canonical"] = "stray"
        rows.append(stray)
        self.write_ledger(rows)
        code, printed = self.build()
        self.assertEqual(code, 1)
        answers = self.identity(self.inventory(), ANSWERS)
        self.assertFalse(answers["holds"])
        self.assertEqual(answers["answers_for_a_form_the_manifest_does_not_carry"], 1)
        self.assertEqual(answers["forms_not_carried"], ["stray"])

    def test_an_answer_that_is_not_the_last_one_breaks_the_build(self):
        rows = self.ledger()
        later = dict(rows[0])
        later["key"] = "k-memory-later"
        rows.append(later)
        self.write_ledger(rows)
        code, printed = self.build()
        self.assertEqual(code, 1)
        answers = self.identity(self.inventory(), ANSWERS)
        self.assertFalse(answers["holds"])
        self.assertEqual(answers["answers_that_are_not_the_last"], 1)

    def test_a_corpus_judged_under_another_question_breaks_the_build(self):
        # the manifest and the ledger are rebuilt together under a question the
        # rule does not register: the rule is the anchor, and it says no
        source = os.path.join(self.corpus, "settings", "pipeline.json")
        os.makedirs(os.path.dirname(source), exist_ok=True)
        with open(source, "w", encoding="utf-8") as fh:
            json.dump({"index": {"link_rule": {"prompt_hash": "0" * 64}}}, fh)
        old = os.environ.get("B2C_SETTINGS")
        os.environ["B2C_SETTINGS"] = source
        try:
            code, printed = self.build()
        finally:
            if old is None:
                os.environ.pop("B2C_SETTINGS", None)
            else:
                os.environ["B2C_SETTINGS"] = old
        self.assertEqual(code, 1)
        question = self.identity(self.inventory(), QUESTION)
        self.assertFalse(question["holds"])
        self.assertIn("the prompt", question["questions_changed"])

    def test_a_book_lost_from_the_corpus_breaks_the_gate(self):
        # the README still names the book, and the corpus does not have it
        code, printed = self.build()
        write_readme(self.corpus, self.inventory())
        with open(self.path("README.md"), "a", encoding="utf-8") as fh:
            fh.write(chr(10) + "| Folder | Book | Chapters | Pages |" + chr(10))
            for book in ("A", "B", "C"):
                fh.write("| " + book + " | the book | 1 | printed |" + chr(10))
        shutil.rmtree(self.path("C"), ignore_errors=True)
        out = io.StringIO()
        with redirect_stdout(out):
            gate = check_inventory.main(["--corpus-root", self.corpus])
        self.assertEqual(gate, 1)
        self.assertIn("C", out.getvalue())

    def test_a_ledger_row_that_is_twice_breaks_the_build(self):
        rows = self.ledger()
        rows.append(dict(rows[0]))
        self.write_ledger(rows)
        code, printed = self.build()
        self.assertEqual(code, 1)
        answers = self.identity(self.inventory(), ANSWERS)
        self.assertFalse(answers["holds"])
        self.assertEqual(answers["answers_in_the_ledger_twice"], 1)

    def test_a_book_without_terms_breaks_the_build(self):
        os.remove(self.path("index", "terms", "C.jsonl"))
        code, printed = self.build()
        self.assertEqual(code, 1)
        books = self.identity(self.inventory(), BOOKS)
        self.assertFalse(books["holds"])
        self.assertEqual(books["books_without_terms"], ["C"])

    def test_every_required_identity_fires_on_its_own_broken_corpus(self):
        breaks = (
            (SEVENTH, self.drop_a_form),
            (COVERAGE, self.drop_a_form),
            (ANCHORS, lambda: write_jsonl(self.path("index", "links",
                                            "forms.jsonl"), [FORMS[0]])),
            (CONCEPTS, lambda: write_jsonl(self.path("index", "concepts.jsonl"),
                                         [])),
            (ANSWERS, lambda: self.write_ledger([row for row in self.ledger()
                                                if row["canonical"] != "memory"])),
            (BOOKS, lambda: os.remove(self.path("index", "terms", "C.jsonl"))),
        )
        for name, break_it in breaks:
            with self.subTest(identity=name):
                shutil.rmtree(self.corpus, ignore_errors=True)
                self.corpus = make_corpus()
                break_it()
                code, printed = self.build()
                self.assertEqual(code, 1, name)
                self.assertFalse(self.identity(self.inventory(), name)["holds"], name)

    def test_a_library_that_has_not_been_judged_is_not_a_broken_library(self):
        # the links have not been judged: the identities that need them say
        # so, and the build does not fail
        os.remove(self.path("index", "manifest", "link.jsonl"))
        os.remove(self.path("index", "links", "form-judgments.jsonl"))
        os.remove(self.path("index", "manifest", "link-run.json"))
        code, printed = self.build()
        self.assertEqual(code, 0, printed)
        inventory = self.inventory()
        self.assertIn(SEVENTH, inventory["not_built"])
        self.assertIn(EVIDENCE, inventory["not_built"])
        self.assertEqual(self.identity(inventory, SEVENTH)["state"], "not_built")
        self.assertEqual(self.identity(inventory, COVERAGE)["state"], "not_built")

    def test_the_failing_inventory_is_written_before_the_exit(self):
        self.drop_a_form()
        code, printed = self.build()
        self.assertEqual(code, 1)
        self.assertFalse(self.identity(self.inventory(), SEVENTH)["holds"])

    def test_the_gate_does_not_excuse_a_broken_corpus(self):
        code, printed = self.build()
        write_readme(self.corpus, self.inventory())
        self.drop_a_form()
        out = io.StringIO()
        with redirect_stdout(out):
            gate = check_inventory.main(["--corpus-root", self.corpus])
        self.assertEqual(gate, 1)
        self.assertIn("does not excuse", out.getvalue())

    def test_the_gate_fails_when_an_identity_is_missing(self):
        inventory = {"identities": [{"name": SEVENTH, "holds": True}]}
        problems = check_inventory.required_problems(inventory)
        self.assertTrue(problems)
        self.assertIn(COVERAGE, " ".join(problems))

    def test_the_intact_corpus_passes_the_gate(self):
        code, printed = self.build()
        write_readme(self.corpus, self.inventory())
        out = io.StringIO()
        with redirect_stdout(out):
            gate = check_inventory.main(["--corpus-root", self.corpus])
        self.assertEqual(gate, 0, out.getvalue())


if __name__ == "__main__":
    unittest.main()