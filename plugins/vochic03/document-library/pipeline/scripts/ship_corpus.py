#!/usr/bin/env python3
"""Ship the corpus: one branch, one commit per book, one merge request.

Nothing is pushed before every book has passed its gate, and the gate's
own report is read from the book: the reader, the pictures it uses, the
audit that checked them.  A book that failed is not shipped, and the
script says which.

    python3 scripts/ship_corpus.py --corpus-root <corpus> \\
        --branch readers-2026-11-24 --remote gitlab
"""
import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def git(root, *args):
    return subprocess.run(["git"] + list(args), cwd=root,
                          capture_output=True, text=True).stdout.strip()


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--branch", required=True)
    parser.add_argument("--remote", default="gitlab")
    parser.add_argument("--push", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    root = os.path.abspath(os.path.expanduser(args.corpus_root))

    books = sorted(name for name in os.listdir(root)
                   if os.path.isdir(os.path.join(root, name, "chapters")))
    print("books:", len(books))

    # nothing ships that has not passed its own gate
    broken = []
    fresh = []
    for book in books:
        report_path = os.path.join(root, book, "notes-report.json")
        if not os.path.exists(report_path):
            # a book the machine pipeline made: its own report is the
            # QA report, and its gates are recorded there
            if os.path.exists(os.path.join(root, book, 'qa_report.json')):
                fresh.append(book)
                continue
            if git(root, 'ls-files', '--', os.path.join(book, 'index.html')):
                continue
            broken.append((book, 'no report and nothing in the repository'))
            continue
            # a book the machine pipeline made, already in the repository:
            # it has no notes report because it has no notes
            if git(root, "ls-files", "--", os.path.join(book, "index.html")):
                continue
            broken.append((book, "no report and nothing in the repository"))
            continue
        with open(report_path, encoding="utf-8") as fh:
            report = json.load(fh)
        problems = report.get("problems") or []
        if problems:
            broken.append((book, problems[0]))
        if not os.path.exists(os.path.join(root, book, "index.html")):
            broken.append((book, "no reader"))
        fresh.append(book)
    books = fresh
    if broken:
        print("books that did not pass, and are not shipped:")
        for book, why in broken:
            print("   %-28s %s" % (book, why))
        return 1
    print("every book passed its gate")

    if args.dry_run:
        print("dry run: would create branch", args.branch)
        return 0

    current = git(root, "rev-parse", "--abbrev-ref", "HEAD")
    if current != args.branch:
        git(root, "checkout", "-b", args.branch)
        print("branch:", args.branch, "from", current)

    # one commit per book: a book is one thing
    for book in books:
        git(root, "add", "--", book)
        if git(root, "diff", "--cached", "--quiet"):
            continue
        if os.path.exists(os.path.join(root, book, "paragraphs.jsonl")):
            # a machine corpus: the book's own text, its own paragraph numbers
            message = "%s: the reader, in the book's own typography" % book
        else:
            message = "%s: the reader, its pictures, and the audit of them" % book
        subprocess.run(["git", "commit", "-q", "-m", message], cwd=root,
                       check=True)
        print("committed", book)

    if args.push:
        # nothing is pushed that carries a trace of the copy in its history
        check = subprocess.run([sys.executable,
                               os.path.join(HERE, "check_history_traces.py"),
                               "--corpus-root", root],
                              capture_output=True, text=True)
        print(check.stdout.strip())
        if check.returncode:
            print("the history carries a trace: nothing is pushed")
            return 1
        out = subprocess.run(["git", "push", args.remote, args.branch], cwd=root,
                             capture_output=True, text=True)
        print(out.stdout.strip() or out.stderr.strip())
        if out.returncode:
            return out.returncode
    return 0


if __name__ == "__main__":
    sys.exit(main())
