#!/usr/bin/env python3
"""Sample the judge's mismatches for a second opinion.

A tier whose mismatch rate is high is held: before its demotions are
applied, a sample of the mismatches is read by someone else.  If the
mismatches are real, the pictures go; if the judge is wrong, the
demotions are held and the tier stays as it is.

This prints the sample; the verdicts come back as a JSON file:

    {"numbered": {"checked": 30, "judge_errors": 2}, ...}

    python3 scripts/adjudicate_mismatches.py --corpus-root <corpus> \\
        --out /tmp/mismatch-cases.txt
"""
import argparse
import json
import os
import random
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--per-tier", type=int, default=30)
    parser.add_argument("--seed", type=int, default=20261124)
    args = parser.parse_args(argv)
    root = os.path.abspath(os.path.expanduser(args.corpus_root))
    random.seed(args.seed)

    cases = []
    for book in sorted(os.listdir(root)):
        path = os.path.join(root, book, "figure-audit.json")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as fh:
            report = json.load(fh)
        for tier, row in report.get("tiers", {}).items():
            for mismatch in row.get("mismatches", []):
                cases.append({"case": "%s|%s|%s" % (book, tier, mismatch.get("id")),
                              "book": book, "tier": tier,
                              "id": mismatch.get("id"),
                              "reason": (mismatch.get("reason") or "").strip()})

    by_tier = {}
    for case in cases:
        by_tier.setdefault(case["tier"], []).append(case)

    lines = []
    picked = []
    for tier, group in sorted(by_tier.items()):
        sample = random.sample(group, min(args.per_tier, len(group)))
        picked.extend(sample)
        for case in sample:
            lines.append("%s :: %s" % (case["case"], case["reason"][:400]))
    with open(args.out, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    print("cases written: %s (%d cases over %d tiers)"
          % (args.out, len(picked), len(by_tier)))
    for tier, group in sorted(by_tier.items()):
        print("   %-18s %d mismatches in all" % (tier, len(group)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
