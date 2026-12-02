#!/usr/bin/env python3
"""scripts/check_answers_reproduced.py - the manifest is what the ledger and
the cache say it is.

The defect this corpus had was a re-derivation that did not replay the
escalation: the answer the tool read again was not the answer the judge gave,
and 2,955 forms dropped out of the manifest without a word.  The fix is tested
on a fixture in the tool own tests.  This checks the same thing on the corpus:
every form is read again from the cached evidence, with the escalation
replayed, and the answer that comes out must be the answer the manifest
carries.  Nothing is asked of a model, and nothing costs money: the answers
are read out of the cache the judge wrote.

    python3 scripts/check_answers_reproduced.py --corpus-root <corpus>
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

import judge_forms  # noqa: E402


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return default


def main(argv=None):
    ap = argparse.ArgumentParser(prog="check_answers_reproduced.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--model", default="")
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    forms = judge_forms.read_jsonl(os.path.join(corpus, "index", "links", "forms.jsonl"))
    history = judge_forms.read_jsonl(os.path.join(corpus, "index", "links", "form-judgments.jsonl"))
    cache = judge_forms.read_cache(os.path.join(corpus, "index", "links"))
    manifest = judge_forms.read_jsonl(os.path.join(corpus, "index", "manifest", "link.jsonl"))
    model = args.model
    if not model:
        run = read_json(os.path.join(corpus, "index", "manifest", "link-run.json"), {}) or {}
        model = (run.get("judge") or {}).get("model") or ""
    decided, incomplete = judge_forms.current_rows(history, forms, corpus, cache, model=model)
    latest = {}
    for canonical in sorted(decided):
        latest[canonical] = decided[canonical]
    for canonical in sorted(incomplete):
        latest.setdefault(canonical, incomplete[canonical])
    committed = dict((row.get("unit"), row) for row in manifest)
    problems = []
    for canonical in sorted(latest):
        row = latest[canonical]
        books = sorted(set(book for group in row["groups"] for book in group))
        unplaced = sorted(row.get("unplaced") or {})
        groups = len(row["groups"])
        was = committed.get(canonical)
        if was is None:
            problems.append("the manifest does not carry the form: " + canonical)
            continue
        if (was.get("books") or []) != books:
            problems.append("the books read again are not the books of the manifest: " + canonical)
            continue
        if (was.get("unplaced") or []) != unplaced:
            problems.append("the books left unplaced read again are not the books of the manifest: " + canonical)
            continue
        if was.get("groups") != groups:
            problems.append("the groups read again are not the groups of the manifest: " + canonical)
    for canonical in sorted(set(committed) - set(latest)):
        problems.append("the manifest carries a form the ledger does not answer: " + canonical)
    print("the forms read again:", len(latest), "| the forms of the manifest:", len(manifest))
    if problems:
        print("FAILED: the answers read again are not the answers of the manifest,")
        print("        and a manifest that does not match the evidence is not a build")
        for problem in problems[:20]:
            print("  ", problem)
        if len(problems) > 20:
            print("   and %d more" % (len(problems) - 20))
        return 1
    print("every answer read again from the evidence is the answer the manifest")
    print("        carries, with the escalation replayed")
    return 0


if __name__ == "__main__":
    sys.exit(main())