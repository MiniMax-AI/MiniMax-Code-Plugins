#!/usr/bin/env python3
"""Audit every book that has a reader.

One book at a time, each with its own sample: the tiers that carry a
picture are judged in full where they are small, and by a fixed-seed
sample where they are large.  The books that are not built yet are left
alone, so this can run while the readers are still being made.

    python3 scripts/audit_all.py --corpus-root <corpus> --workers 8
"""
import argparse
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--sample", type=int, default=25)
    parser.add_argument("--census", default="description-match,probable,inferred")
    parser.add_argument("--candidates", type=int, default=10)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--judge", default="gemini")
    parser.add_argument("--controls", type=int, default=12)
    parser.add_argument("--only", default="", help="comma separated books")
    args = parser.parse_args(argv)
    root = os.path.abspath(os.path.expanduser(args.corpus_root))

    wanted = [b.strip() for b in args.only.split(",") if b.strip()]
    books = sorted(name for name in os.listdir(root)
                   if os.path.isdir(os.path.join(root, name, "chapters")))
    if wanted:
        books = [b for b in books if b in wanted]

    for book in books:
        reader = os.path.join(root, book, "index.html")
        manifest = os.path.join(root, book, "figures.json")
        if not os.path.exists(reader) or not os.path.exists(manifest):
            print("skip %s: no reader yet" % book)
            continue
        started = time.time()
        out = subprocess.run(
            [sys.executable, os.path.join(HERE, "scripts", "audit_figures.py"),
             "--corpus-root", root, "--book", book,
             "--sample", str(args.sample), "--census", args.census,
             "--candidates", str(args.candidates),
             "--workers", str(args.workers), "--judge", args.judge,
             "--controls", str(args.controls)],
            capture_output=True, text=True)
        if out.returncode:
            print("FAILED %s: %s" % (book, out.stderr.strip()[-300:]))
            continue
        print("%-28s %5.1fs" % (book, time.time() - started))
        for line in out.stdout.splitlines():
            if line.startswith(("numbered", "verified", "description-match",
                                "probable", "inferred", "candidates",
                                "control", "judge")):
                print("   ", line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
