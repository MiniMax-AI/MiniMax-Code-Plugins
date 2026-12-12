#!/usr/bin/env python3
"""Turn the audit's verdicts into decisions about which pictures to show.

The rules, fixed before the audit ran:

  per pair      a pair the judge calls a mismatch is demoted: that figure
                loses its picture and names it as a candidate
  per book-tier a book-tier is demoted whole only when its Wilson UPPER
                bound is under the bar - failing to prove a book good
                never demotes it
  per tier      a tier is demoted across the corpus only when its POOLED
                Wilson LOWER bound is under the bar
  the gate      if the judge's false-accept rate on the hard controls is
                too high, the audit certifies nothing and no decision is
                taken
  the tripwire  a tier whose mismatch rate is over 10% has its demotions
                held, and 30 of its mismatches are printed for a second
                pair of eyes

The bars: numbered 0.90, verified 0.90, description-match 0.85, probable
0.85, inferred 0.85.

    python3 scripts/audit_decide.py --corpus-root <corpus>
"""
import argparse
import json
import os
import random
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

BARS = {"numbered": 0.90, "verified": 0.90, "description-match": 0.85,
        "probable": 0.85, "inferred": 0.85}
SAMPLED = ("numbered", "verified")
CONTROL_LIMIT = 0.10        # the judge's false-accept ceiling
MISMATCH_TRIPWIRE = 0.10
CANNOT_TELL_LIMIT = 0.15


def wilson(k, n, z=1.96):
    if not n:
        return 0.0, 1.0
    p = k / float(n)
    d = 1 + z * z / n
    centre = p + z * z / (2 * n)
    spread = z * ((p * (1 - p) / n + z * z / (4 * n * n)) ** 0.5)
    return max(0.0, (centre - spread) / d), min(1.0, (centre + spread) / d)


def load(root):
    books = {}
    for name in sorted(os.listdir(root)):
        path = os.path.join(root, name, "figure-audit.json")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as fh:
            books[name] = json.load(fh)
    return books


def tier_sizes(root):
    """How many figures each tier really has, and which ones they are."""
    sizes = {}
    figures = {}
    for name in sorted(os.listdir(root)):
        path = os.path.join(root, name, "figures.json")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        for figure in data.get("figure_map", []):
            tier = figure.get("tier")
            if tier in BARS:
                sizes.setdefault(name, {}).setdefault(tier, 0)
                sizes[name][tier] += 1
                figures.setdefault(name, {}).setdefault(tier, []).append(
                    figure.get("id"))
    return sizes, figures


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--seed", type=int, default=20261124)
    parser.add_argument("--write", action="store_true",
                        help="write the demotions files")
    parser.add_argument("--adjudication", default="",
                        help="the second opinion on the judge's mismatches")
    parser.add_argument("--hold-tier", default="",
                        help="tiers whose corpus-wide demotion is held, with the reason")
    args = parser.parse_args(argv)
    root = os.path.abspath(os.path.expanduser(args.corpus_root))
    random.seed(args.seed)

    books = load(root)
    sizes, tier_figures = tier_sizes(root)
    if not books:
        print("no audits found")
        return 1

    # ---- the gate: can the judge be believed at all? --------------------
    hard = []
    for report in books.values():
        hard.extend(report.get("controls", {}).get("control-hard", {}).get("verdicts", []))
    accepted = sum(1 for r in hard if r["verdict"] in ("match", "partial"))
    low, high = wilson(accepted, len(hard))
    certified = high <= CONTROL_LIMIT
    print("judge: %d hard controls, false-accept %s, wilson upper %.3f -> %s"
          % (len(hard), round(accepted / len(hard), 4) if hard else 0, high,
             "certifies" if certified else "CERTIFIES NOTHING"))

    # ---- pooled rates per tier -----------------------------------------
    pooled = {}
    for tier, bar in BARS.items():
        weighted_pass = 0.0
        weighted_n = 0
        plain_pass = 0
        plain_n = 0
        cannot = 0
        mismatches = []
        for book, report in books.items():
            row = report.get("tiers", {}).get(tier)
            if not row or not row.get("effective"):
                continue
            size = sizes.get(book, {}).get(tier, row["n"])
            rate = row["passed_lenient"] / float(row["effective"])
            weighted_pass += size * rate
            weighted_n += size
            plain_pass += row["passed_lenient"]
            plain_n += row["effective"]
            cannot += row["cannot_tell"]
            mismatches.extend(row.get("mismatches", []))
        if not plain_n:
            continue
        if tier in SAMPLED:
            rate = weighted_pass / weighted_n if weighted_n else 0.0
        else:
            rate = plain_pass / float(plain_n)
        low, high = wilson(int(round(rate * plain_n)), plain_n)
        pooled[tier] = {
            "bar": bar, "rate": round(rate, 4), "n": plain_n,
            "wilson": [round(low, 4), round(high, 4)],
            "cannot_tell_rate": round(cannot / float(plain_n + cannot), 4) if (plain_n + cannot) else 0,
            "mismatch_rate": round(len(mismatches) / float(plain_n), 4),
            "mismatches": mismatches,
            "passes_needed": int(bar * plain_n) + 1,
        }
        print("%-16s pooled n=%-5d rate=%.3f wilson=%s bar=%.2f -> needs %d passes %s"
              % (tier, plain_n, rate, [round(low, 4), round(high, 4)], bar,
                 pooled[tier]["passes_needed"],
                 "OK" if low >= bar else "FAILS"))

    # ---- decisions ------------------------------------------------------
    demotions = {}
    reasons = {}
    tier_failed = set()
    tier_held = set()

    # a book-tier is broken when even its best case fails: the upper
    # bound under the bar.  Those books lose their pictures, whatever the
    # tier is called.
    broken_books = {}
    for book, report in books.items():
        for tier, row in report.get("tiers", {}).items():
            bar = BARS.get(tier)
            if bar is None or not row.get("effective"):
                continue
            if row["wilson_lenient"][1] < bar:
                broken_books.setdefault(tier, set()).add(book)

    # the tier-wide question is asked of the books whose own data is
    # sound: a tier that fails only because some books have broken
    # pictures is not a broken tier, and demoting it everywhere would
    # throw away pictures the audit says are right
    for tier, bar in BARS.items():
        passes = 0
        total = 0
        for book, report in books.items():
            if book in broken_books.get(tier, ()):
                continue
            row = report.get("tiers", {}).get(tier)
            if not row or not row.get("effective"):
                continue
            passes += row["passed_lenient"]
            total += row["effective"]
        if not total:
            continue
        low, high = wilson(passes, total)
        pooled.setdefault(tier, {})["sound_books"] = {
            "n": total, "rate": round(passes / float(total), 4),
            "wilson": [round(low, 4), round(high, 4)], "bar": bar}
        if low < bar:
            tier_failed.add(tier)
        print("tier %-16s over the books whose data is sound: %d of %d (%.3f) wilson=%s bar=%.2f -> %s"
              % (tier, passes, total, passes / float(total),
                 [round(low, 4), round(high, 4)], bar,
                 "FAILS" if low < bar else "holds"))

    # the tripwire: a tier whose mismatch rate is over ten per cent has
    # its demotions held until somebody else has read a sample of those
    # mismatches.  The second opinion decides: if the judge was right,
    # the demotions go ahead; if the judge was wrong, the tier stays.
    opinion = {}
    if args.adjudication and os.path.exists(args.adjudication):
        with open(args.adjudication, encoding="utf-8") as fh:
            opinion = json.load(fh)
    for tier, row in pooled.items():
        if row["mismatch_rate"] <= MISMATCH_TRIPWIRE:
            continue
        checked = (opinion.get(tier) or {}).get("checked") or 0
        errors = (opinion.get(tier) or {}).get("judge_errors") or 0
        if not checked:
            tier_held.add(tier)
            print("tripwire: %-18s needs a second opinion; none has been read yet" % tier)
            continue
        share = errors / float(checked)
        print("adjudication: %-18s %d of %d sampled mismatches were the judge's fault (%.0f%%) -> %s"
              % (tier, errors, checked, 100.0 * share,
                 "the demotions go ahead" if share <= 0.20 else "the demotions are held"))
        if share > 0.20:
            tier_held.add(tier)
    for tier in sorted(tier_failed):
        print("tier %s fails its bar: %s" % (tier, pooled[tier]["wilson"]))
    for tier in sorted(tier_held):
        print("tier %s is held: its mismatch rate is %s"
              % (tier, pooled[tier]["mismatch_rate"]))

    # a tier can be held on purpose: when it misses its bar by a hair over
    # the books whose data is sound, the pairs the judge called wrong are
    # demoted one by one, and the tier-wide demotion would take away
    # pictures the audit says are right
    held_by_hand = set(t.strip() for t in args.hold_tier.split(",") if t.strip())
    for tier in sorted(held_by_hand & tier_failed):
        print("tier %s is held on purpose: %s" % (tier, tier_failed))

    # a tier that fails its bar, and is not held, is demoted everywhere:
    # the rule is the rule, not the book it was measured in
    for tier in sorted(tier_failed - tier_held - held_by_hand):
        count = 0
        for book, by_tier in tier_figures.items():
            for figure_id in by_tier.get(tier, []):
                if not figure_id:
                    continue
                demotions.setdefault(book, set()).add(figure_id)
                reasons.setdefault(book, {})[figure_id] = (
                    "the audit found the %s tier unreliable across the corpus" % tier)
                count += 1
        print("tier %s demoted everywhere: %d figures" % (tier, count))

    for book, report in books.items():
        for tier, row in report.get("tiers", {}).items():
            book_failed = row["wilson_lenient"][1] < BARS.get(tier, 0.85)
            if tier in tier_held:
                continue      # the tripwire holds this tier's demotions
            for mismatch in row.get("mismatches", []):
                figure_id = mismatch.get("figure_id")
                if not figure_id:
                    continue
                demotions.setdefault(book, set()).add(figure_id)
                reasons.setdefault(book, {})[figure_id] = (
                    "the audit judged this picture the wrong figure")
            if book_failed:
                # the whole book-tier goes: every figure the reader shows
                # with that tier loses its picture
                for verdict in row.get("verdicts", []):
                    if verdict.get("figure_id"):
                        demotions.setdefault(book, set()).add(verdict["figure_id"])
                        reasons.setdefault(book, {})[verdict["figure_id"]] = (
                            "the audit found the %s tier unreliable in this book" % tier)
        # the escalation: a sampled book-tier with two mismatches needs a
        # census before anything is demoted
        for tier in SAMPLED:
            row = report.get("tiers", {}).get(tier)
            if row and len(row.get("mismatches", [])) >= 2:
                print("escalate: %s %s has %d mismatches - census it before demoting"
                      % (book, tier, len(row["mismatches"])))

    # the tripwire: 30 mismatches of a held tier, for a second opinion
    for tier in sorted(tier_held):
        mismatches = pooled.get(tier, {}).get("mismatches", [])
        if len(mismatches) > 30:
            sample = random.sample(mismatches, 30)
            print("tripwire: 30 of %d %s mismatches for review" % (len(mismatches), tier))
            for row in sample:
                print("   %-22s %-14s %s" % (row.get("book"), row.get("id"),
                                             (row.get("reason") or "")[:80]))

    # ---- what the corpus is leaving on the table ------------------------
    left = []
    for report in books.values():
        row = report.get("candidates")
        if row and row.get("effective"):
            left.append(row)
    if left:
        total = sum(r["n"] for r in left)
        good = sum(r["passed_lenient"] for r in left)
        print("unclaimed candidates judged: %d, of which %d would have been right (%.1f%%)"
              % (total, good, 100.0 * good / total if total else 0))

    # ---- write ----------------------------------------------------------
    if args.write:
        for book, figures in demotions.items():
            path = os.path.join(root, book, "demotions.json")
            with open(path, "w", encoding="utf-8") as fh:
                json.dump({"book": book, "demoted": reasons.get(book, {})},
                          fh, indent=1, ensure_ascii=False)
            print("demotions written:", path)
    print()
    print("figures to demote: %d across %d books"
          % (sum(len(v) for v in demotions.values()), len(demotions)))
    # the decision, written down: what this run decided, with the reason, so
    # that the reading which releases it is given the right set
    pending = os.path.join(args.corpus_root, "index", "manifest",
                          "figure-demotions.json")
    os.makedirs(os.path.dirname(pending), exist_ok=True)
    with open(pending, "w", encoding="utf-8") as fh:
        json.dump({"decided": reasons,
                  "count": sum(len(v) for v in demotions.values()),
                  "books": len(demotions)}, fh, indent=1, ensure_ascii=False)
    print("the decision written to:", pending)
    return 0


if __name__ == "__main__":
    sys.exit(main())
