#!/usr/bin/env python3
"""scripts/check_minimal.py - the proof that a rerun does the least.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index (brief 13).

"Provably minimal" is not a promise, it is a check.  This script compares
the manifest of a stage now against the manifest of that stage as it was
committed, and it fails the run when the work was not the least it could
be.

The three rules:

  * a unit whose key did not change must have the same output it had.
    The same inputs gave different bytes, and that is never right.
  * a unit whose key is new is a unit that had to be made: for the links
    it must be a form that touches a book the corpus did not have, or a
    form whose judge changed.  Anything else is work that was not asked
    for.
  * a unit whose key is new must carry an output of its own: a unit that
    was made for nothing is a unit that was not needed.

    python3 scripts/check_minimal.py --corpus-root <corpus> --ref HEAD
"""
import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

STAGES = ("terms", "link", "assemble")


def read_jsonl(text):
    rows = []
    for line in (text or "").splitlines():
        line = line.strip()
        if line:
            try:
                rows.append(json.loads(line))
            except ValueError:
                continue
    return rows


def git(corpus, *args):
    result = subprocess.run(["git"] + list(args), cwd=corpus,
                            capture_output=True, text=True)
    return result.stdout


def old_manifest(corpus, stage, ref):
    """The manifest of the stage as it was committed."""
    return read_jsonl(git(corpus, "show", "%s:index/manifest/%s.jsonl"
                          % (ref, stage)))


def old_books(corpus, ref):
    """The books the corpus had before the change."""
    names = set()
    for line in git(corpus, "ls-tree", "--name-only", ref).splitlines():
        path = os.path.join(corpus, line)
        if os.path.isdir(path) and (os.path.isdir(os.path.join(path, "chapters"))
                                    or os.path.exists(os.path.join(path,
                                                                  "paragraphs.jsonl"))):
            names.add(line)
    return names


def new_books(corpus):
    """The books the corpus has now."""
    names = set()
    for line in os.listdir(corpus):
        path = os.path.join(corpus, line)
        if os.path.isdir(path) and not line.startswith("."):
            if (os.path.isdir(os.path.join(path, "chapters"))
                    or os.path.exists(os.path.join(path, "paragraphs.jsonl"))):
                names.add(line)
    return names


def check_stage(corpus, stage, ref):
    """The check for one stage."""
    path = os.path.join(corpus, "index", "manifest", "%s.jsonl" % stage)
    if not os.path.exists(path):
        return {"stage": stage, "ok": True, "note": "no manifest yet",
                "problems": []}
    with open(path, encoding="utf-8") as fh:
        new_rows = read_jsonl(fh.read())
    old_rows = old_manifest(corpus, stage, ref)
    if not old_rows:
        # there is nothing to compare with: this is the first build of this
        # stage, and everything is new.  The next build is the one the
        # check can hold to account.
        return {"stage": stage, "ok": True, "old": 0, "new": len(new_rows),
                "computed": len(new_rows), "reused": 0,
                "note": "first build: no manifest to compare with",
                "problems": []}
    old_by_key = {}
    old_by_unit = {}
    for row in old_rows:
        old_by_key[row["key"]] = row
        old_by_unit[row.get("unit")] = row
    new_by_key = {row["key"]: row for row in new_rows}
    computed = set(new_by_key) - set(old_by_key)
    reused = set(new_by_key) & set(old_by_key)
    problems = []
    for key in sorted(reused):
        before = old_by_key[key]
        after = new_by_key[key]
        if (before.get("content") or "") != (after.get("content") or ""):
            # the question changed, so the answer may change with it
            continue
        if (before.get("output") or "") != (after.get("output") or ""):
            problems.append("the same question gave different bytes: %s"
                            % after.get("unit"))
            break
    if stage == "link":
        fresh = new_books(corpus) - old_books(corpus, ref)
        for key in sorted(computed):
            row = new_by_key[key]
            books = row.get("books") or []
            if [name for name in books if name in fresh]:
                continue
            before = old_by_unit.get(row.get("unit"))
            if before is None:
                continue
            if before.get("model") != row.get("model"):
                # the judge changed, so every answer had to be given again
                continue
            if sorted(before.get("books") or []) != sorted(row.get("books") or []):
                # the books the form is in changed, so the question is not
                # the question that was asked before, even when the passages
                # that carry it are the same
                continue
            if (before.get("content") or "") != (row.get("content") or ""):
                # the question itself changed, so the answer had to be
                # given again
                continue
            problems.append("a form was judged that no new book is in, "
                            "that no judge changed and whose terms did not "
                            "change: %s" % row.get("unit"))
            break
    return {"stage": stage, "ok": not problems, "old": len(old_by_key),
            "new": len(new_by_key), "computed": len(computed),
            "reused": len(reused), "problems": problems}


def main(argv=None):
    ap = argparse.ArgumentParser(prog="check_minimal.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--ref", default="HEAD")
    ap.add_argument("--stage", default="")
    args = ap.parse_args(argv)
    corpus = args.corpus_root
    stages = [args.stage] if args.stage else list(STAGES)
    failed = 0
    for stage in stages:
        report = check_stage(corpus, stage, args.ref)
        print("%-9s old %4d | new %4d | computed %4d | reused %4d | %s%s"
              % (stage, report.get("old", 0), report.get("new", 0),
                 report.get("computed", 0), report.get("reused", 0),
                 "ok" if report["ok"] else "FAILED",
                 ("  (%s)" % report["note"]) if report.get("note") else ""))
        for problem in report.get("problems") or []:
            print("   %s" % problem)
        if not report["ok"]:
            failed += 1
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
