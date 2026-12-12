#!/usr/bin/env python3
"""The tester that tests the tester: plant the held-out pairs and see.

The held-out pairs have a known truth - the book's own numbering says
whether a picture is the figure it was shown for.  They are planted in a
batch of real pairs, the judge is asked about each of them in the same
words and with the same pictures, and the rate at which it catches the
wrong ones is measured.  A judge that accepts a wrong picture eight times
in a hundred makes a tier look eight points better than it is, and this
is where that number comes from.

    python3 scripts/audit_plant.py --heldout calibration/heldout.jsonl
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus.judge import Judge  # noqa: E402
from book2corpus.pipeline import (CircuitBreaker, Ledger,  # noqa: E402
                                 Settings, wilson)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="audit_plant.py")
    ap.add_argument("--heldout", default=os.path.join(HERE, "calibration", "heldout.jsonl"))
    ap.add_argument("--library", default=os.path.expanduser(
        "~/Library/Mobile Documents/com~apple~CloudDocs/Textbooks"))
    ap.add_argument("--corpus-root", default=os.path.expanduser(
        "~/Documents/GitHub/textbooks"))
    ap.add_argument("--limit", type=int, default=40, help="how many of each")
    ap.add_argument("--model", default="")
    args = ap.parse_args(argv)

    settings = Settings()
    judge_settings = dict(settings["judge"])
    if args.model:
        judge_settings["model"] = args.model
    ledger = Ledger(settings["money"]["prices"])
    breaker = CircuitBreaker(judge_settings)
    judge = Judge(judge_settings, ledger, breaker)

    heldout = []
    with open(args.heldout, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                heldout.append(json.loads(line))
    right = [row for row in heldout if row.get("truth") == "right"][:args.limit]
    wrong = [row for row in heldout if row.get("truth") == "wrong"][:args.limit]

    def ask(row):
        path = os.path.join(args.library, row["picture"])
        if not os.path.exists(path):
            return None
        answer = judge.judge(path, "figure", row.get("caption") or "",
                             row.get("description") or "")
        return answer.get("verdict")

    started = time.time()
    results = []
    for row in right + wrong:
        verdict = ask(row)
        results.append((row, verdict))
        print("  %-6s %-22s -> %s" % (row.get("truth"), row.get("picture_id"), verdict),
              flush=True)

    caught = [1 for row, verdict in results
              if row.get("truth") == "wrong" and verdict in ("mismatch", "cannot_tell")]
    missed = [1 for row, verdict in results
              if row.get("truth") == "wrong" and verdict not in ("mismatch", "cannot_tell")]
    accepted = [1 for row, verdict in results
                if row.get("truth") == "right" and verdict in ("match", "partial")]
    refused = [1 for row, verdict in results
               if row.get("truth") == "right" and verdict not in ("match", "partial")]
    print()
    print("Planted pairs")
    print()
    print("| Measure | Value |")
    print("| --- | --- |")
    print("| Planted wrong pairs | %d |" % len(wrong))
    print("| Caught | %d (%.0f%%) |" % (len(caught), 100.0 * len(caught) / max(1, len(wrong))))
    print("| Missed | %d |" % len(missed))
    print("| Sensitivity, lower bound | %.3f |" % wilson(len(caught), len(wrong)))
    print("| Planted right pairs | %d |" % len(right))
    print("| Accepted | %d (%.0f%%) |" % (len(accepted), 100.0 * len(accepted) / max(1, len(right))))
    print("| Refused | %d |" % len(refused))
    print("| Specificity, lower bound | %.3f |" % wilson(len(accepted), len(right)))
    print("| Cost | $%.4f |" % ledger.usd())
    print("| Time | %.0f s |" % (time.time() - started))
    floor = judge_settings.get("sensitivity_floor", 0.85)
    holds = wilson(len(caught), len(wrong)) >= floor and wilson(len(accepted), len(right)) >= floor
    print()
    print("the judge %s the floor of %.2f" % ("holds" if holds else "does not hold", floor))
    return 0 if holds else 1


if __name__ == "__main__":
    sys.exit(main())
