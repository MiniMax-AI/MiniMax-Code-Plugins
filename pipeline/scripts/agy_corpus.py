#!/usr/bin/env python3
"""scripts/agy_corpus.py - the corpus job, stepped through the Antigravity CLI.

The job is the work the corpus still owes: the blind read of the links, the
re-judge by the Argon model, the rebuild that applies both fixes, and the
record that says what the corpus then carries.  Each step is run once, in
order, and a step that has run is not run again.  The steps are paced by the
door: one step at a time, and a step that fails because the door has no
allowance left is waited out, not retried into.

    python3 scripts/agy_corpus.py --corpus-root <corpus> [--step <name>]
    python3 scripts/agy_corpus.py --corpus-root <corpus> --status
"""
import argparse
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOOL = HERE
LOG = os.path.join(HERE, "runs", "agy_corpus", "job-log.jsonl")
LOCK = os.path.join(HERE, "runs", "agy_corpus", "job.lock")
ARGON = "gemini-4-argon"
CARBON = "gemini-4-carbon"
READ = os.path.join(os.path.expanduser("~"), ".minimax", "sessions",
        "mvs_20afcbb9507247ef9f8b758aa7dfd2a7", "workspace",
        "read-2026-11-30")


def steps_for(corpus):
    """The job, in order: each step is a command and the marker it leaves."""
    read = READ
    return [
        {"name": "read-narrow-argon",
         "marker": os.path.join(read, "argon", "narrow", "done"),
         "command": ["python3", os.path.join(TOOL, "scripts", "link_read.py"),
                     "run", "--packets", read, "--out", os.path.join(read, "argon"),
                     "--model", ARGON, "--door", "gemini-api", "--stage", "narrow",
                     "--workers", "1", "--timeout", "2400"]},
        {"name": "read-narrow-carbon",
         "marker": os.path.join(read, "carbon", "narrow", "done"),
         "command": ["python3", os.path.join(TOOL, "scripts", "link_read.py"),
                     "run", "--packets", read, "--out", os.path.join(read, "carbon"),
                     "--model", CARBON, "--door", "gemini-api", "--stage", "narrow",
                     "--workers", "1", "--timeout", "2400"]},
        {"name": "read-wide",
         "marker": os.path.join(read, "wide", "done"),
         "command": ["bash", os.path.join(TOOL, "scripts", "run_read_wide.sh"),
                     read]},
        {"name": "read-scored",
         "marker": os.path.join(corpus, "index", "manifest",
                                "link-read-2026-12-01.json"),
         "command": ["bash", os.path.join(TOOL, "scripts", "score_the_read.sh"),
                     corpus, read]},
        {"name": "re-judge",
         "marker": os.path.join(corpus, "index", "manifest", "link-run-2026-12-01.json"),
         "command": ["python3", os.path.join(TOOL, "scripts", "judge_forms.py"),
                     "--corpus-root", corpus]},
        {"name": "rebuild",
         "marker": os.path.join(corpus, "index", "manifest", "inventory.json"),
         "command": ["bash", os.path.join(TOOL, "scripts", "rebuild_all.sh"),
                     "--corpus-root", corpus, "--with-links"]},
    ]


def log(step, state, detail):
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, "a", encoding="utf-8") as handle:
        handle.write(json.dumps({"step": step, "state": state,
                                 "detail": detail, "when": time.time()},
                                ensure_ascii=False) + chr(10))


def claim_the_lock():
    os.makedirs(os.path.dirname(LOCK), exist_ok=True)
    try:
        handle = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        os.write(handle, str(os.getpid()).encode())
        os.close(handle)
        return True
    except FileExistsError:
        return False


def main(argv=None):
    parser = argparse.ArgumentParser(prog="agy_corpus.py")
    parser.add_argument("--corpus-root", default="")
    parser.add_argument("--step", default="")
    parser.add_argument("--status", action="store_true")
    parser.add_argument("--wait", type=int, default=600)
    args = parser.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    steps = steps_for(corpus)
    if args.status:
        for step in steps:
            done = os.path.exists(os.path.join(os.path.dirname(LOG), "done-" + step["name"]))
            print("%-20s %s" % (step["name"], "done" if done else "to do"))
        return 0
    if not claim_the_lock():
        print("another run holds the lock; the door serves one job at a time")
        return 0
    try:
        for step in steps:
            if args.step and step["name"] != args.step:
                continue
            done = os.path.join(os.path.dirname(LOG), "done-" + step["name"])
            if os.path.exists(done):
                continue
            print("==> %s" % step["name"])
            log(step["name"], "start", " ".join(step["command"][:4]))
            code = subprocess.call(step["command"], cwd=TOOL)
            log(step["name"], "end", "the command returned %d" % code)
            if code == 0:
                with open(done, "w", encoding="utf-8") as handle:
                    handle.write(step["name"] + chr(10))
            if code != 0:
                print("    the step did not finish; the door may have no allowance")
                print("    waiting %d seconds" % args.wait)
                time.sleep(args.wait)
    finally:
        if os.path.exists(LOCK):
            os.remove(LOCK)
    return 0


if __name__ == "__main__":
    sys.exit(main())