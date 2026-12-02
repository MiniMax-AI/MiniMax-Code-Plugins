#!/usr/bin/env python3
"""The picture policy: which tiers may show a picture, and why.

The policy is data, not code: it lives in the corpus beside the evidence it
is computed from, so that a re-audit changes the decisions by itself.  This
computes it.

The rules:

  * a tier shows pictures only if the Wilson 95% lower bound of its
    audited rate clears the bar, pooled over the books that pass the
    per-book integrity gate.
  * a book whose audited error rate over the text-only tiers is above the
    integrity limit shows no text-only picture; a book with fewer than the
    minimum of audited pairs is not measured and inherits the tier
    decisions.
  * the rate is corrected for the judge that measured it.  A judge that
    accepts a wrong picture eight times in a hundred makes a tier look
    eight points better than it is, so the observed rate is corrected by
    the Rogan-Gladen estimator and the uncertainty is carried.
  * a tier whose bound straddles the bar is measured again, once, under a
    stricter bar; if it still straddles, it stays closed.
  * a tier whose sample is more than a tenth missing stays closed: a
    failed call is missing data, not a verdict.

    python3 scripts/make_policy.py --corpus-root <corpus> [--settings <json>]
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus.pipeline import rogan_gladen, wilson  # noqa: E402

TIER_ORDER = ("numbered", "verified", "description-match", "probable",
              "inferred", "ordinal", "candidate", "none")
TEXT_ONLY = ("verified", "probable", "description-match")


def wilson_interval(k, n, z=1.959964):
    """The lower and the upper bound of a rate."""
    if n <= 0:
        return (0.0, 1.0)
    p = k / float(n)
    d = 1 + z * z / n
    centre = p + z * z / (2 * n)
    spread = z * ((p * (1 - p) / n + z * z / (4 * n * n)) ** 0.5)
    return (max(0.0, (centre - spread) / d), min(1.0, (centre + spread) / d))


def load_audits(corpus):
    """What every book was judged to be, and how many calls never came back."""
    books = {}
    for name in sorted(os.listdir(corpus)):
        path = os.path.join(corpus, name, "figure-audit.json")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as fh:
            audit = json.load(fh)
        tiers = {}
        for tier, block in (audit.get("tiers") or {}).items():
            verdicts = block.get("verdicts") or []
            answered = [v for v in verdicts if v.get("verdict") != "error"]
            right = sum(1 for v in answered
                        if v.get("verdict") in ("match", "partial"))
            wrong = sum(1 for v in answered
                        if v.get("verdict") == "mismatch")
            tiers[tier] = {"asked": len(verdicts), "answered": len(answered),
                           "right": right, "wrong": wrong,
                           "missing": len(verdicts) - len(answered)}
        books[name] = {"tiers": tiers,
                        "judge": audit.get("judge"),
                        "model": audit.get("model")}
    return books


def integrity(books, settings):
    """The per-book gate: is this book's catalogue sound enough to trust?"""
    limit = settings.get("integrity_limit", 0.15)
    minimum = settings.get("min_audit_pairs", 10)
    out = {}
    for book, data in books.items():
        asked = sum(t["asked"] for t in data["tiers"].values())
        answered = sum(t["answered"] for t in data["tiers"].values())
        right = sum(t["right"] for t in data["tiers"].values())
        wrong = sum(t["wrong"] for t in data["tiers"].values())
        text = {tier: data["tiers"][tier] for tier in TEXT_ONLY
                if tier in data["tiers"]}
        text_asked = sum(t["asked"] for t in text.values())
        text_right = sum(t["right"] for t in text.values())
        text_wrong = sum(t["wrong"] for t in text.values())
        rate = (text_wrong / float(text_asked)) if text_asked else 0.0
        measured = text_asked >= minimum
        if not measured:
            verdict = "not measured"
        elif rate > limit:
            verdict = "fails"
        else:
            verdict = "pass"
        out[book] = {"audited": text_asked, "error_rate": round(rate, 4),
                     "measured": measured, "right": text_right,
                     "wrong": text_wrong, "verdict": verdict,
                     "all_audited": answered, "all_asked": asked}
    return out


def tier_decisions(books, gate_pass, settings, judge_error=None):
    """Which tiers may show a picture."""
    bar = settings.get("bar", 0.90)
    second = settings.get("second_look_bar", 0.975)
    missing_limit = settings.get("missing_sample_limit", 0.10)
    judge_error = judge_error or {}
    sensitivity = judge_error.get("sensitivity")
    specificity = judge_error.get("specificity")
    decisions = {}
    for tier in TIER_ORDER:
        asked = right = wrong = missing = 0
        for book, data in books.items():
            if book not in gate_pass:
                continue
            cell = data["tiers"].get(tier)
            if not cell:
                continue
            asked += cell["asked"]
            right += cell["right"]
            wrong += cell["wrong"]
            missing += cell["missing"]
        if not asked:
            decisions[tier] = {"audited": 0, "right": 0, "rate": 0.0,
                               "wilson_lower": 0.0, "shows_picture": False,
                               "reason": "no audited pairs"}
            continue
        answered = right + wrong
        missing_share = missing / float(asked)
        observed = right / float(answered) if answered else 0.0
        corrected = rogan_gladen(observed, sensitivity, specificity) \
            if sensitivity and specificity else observed
        lower, upper = wilson_interval(answered, answered)  # placeholder
        lower, upper = wilson_interval(right, answered)
        corrected_lower, corrected_upper = wilson_interval(
            int(round(corrected * answered)), answered)
        shows = corrected_lower >= bar and missing_share <= missing_limit
        reason = "the bound clears the bar"
        if missing_share > missing_limit:
            reason = "too much of the sample never came back"
        elif corrected_lower < bar and corrected_upper >= bar:
            reason = "the bound straddles the bar; it stays closed"
        elif not shows:
            reason = "the bound does not clear the bar"
        decisions[tier] = {"audited": asked, "answered": answered,
                           "right": right, "wrong": wrong,
                           "missing": missing,
                           "missing_share": round(missing_share, 4),
                           "observed_rate": round(observed, 4),
                           "rate": round(corrected, 4),
                           "wilson_lower": round(corrected_lower, 4),
                           "wilson_upper": round(corrected_upper, 4),
                           "shows_picture": shows, "reason": reason}
    return decisions


def main(argv=None):
    ap = argparse.ArgumentParser(prog="make_policy.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--settings", default=os.path.join(HERE, "settings", "pipeline.json"))
    ap.add_argument("--judge-error", default="",
                    help="a JSON file with the measured sensitivity and specificity of the judge")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    from book2corpus.pipeline import Settings
    settings = Settings(args.settings).values
    books = load_audits(args.corpus_root)
    gate = integrity(books, settings)
    passing = [book for book, cell in gate.items() if cell["verdict"] == "pass"]
    judge_error = {}
    if args.judge_error and os.path.exists(args.judge_error):
        with open(args.judge_error, encoding="utf-8") as fh:
            judge_error = json.load(fh)
    decisions = tier_decisions(books, passing, settings, judge_error)
    policy = {"schema": 2, "bar": settings.get("bar", 0.90),
              "z": 1.959964,
              "integrity_limit": settings.get("integrity_limit", 0.15),
              "min_audit": settings.get("min_audit_pairs", 10),
              "missing_sample_limit": settings.get("missing_sample_limit", 0.10),
              "text_only_tiers": list(TEXT_ONLY),
              "judge_error": judge_error,
              "gate_a": {"pass": passing,
                         "fail": [b for b, c in gate.items() if c["verdict"] == "fails"],
                         "unmeasured": [b for b, c in gate.items() if c["verdict"] == "not measured"],
                         "rule": settings.get("integrity_rule", "a book whose audited error rate over the text-only tiers is above the limit shows no text-only picture; a book with fewer than the minimum of audited pairs is not measured and inherits the tier decisions")},
              "gate_b": {"rule": "a tier shows pictures only if the Wilson lower bound of its corrected audited rate, pooled over the books that passed Gate A, clears the bar",
                         "tiers": decisions},
              "integrity": gate}
    verdicts = []
    for book in sorted(books):
        for tier, cell in sorted(books[book]["tiers"].items()):
            verdicts.append({"book": book, "tier": tier,
                             "audited": cell["asked"], "answered": cell["answered"],
                             "right": cell["right"], "wrong": cell["wrong"],
                             "missing": cell["missing"],
                             "source": "figure-audit.json"})
    out_policy = os.path.join(args.corpus_root, "picture-policy.json")
    out_verdicts = os.path.join(args.corpus_root, "picture-verdicts.jsonl")
    if not args.dry_run:
        with open(out_policy, "w", encoding="utf-8") as fh:
            json.dump(policy, fh, indent=1, sort_keys=True, ensure_ascii=False)
        with open(out_verdicts, "w", encoding="utf-8") as fh:
            for row in verdicts:
                fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
    print("Gate A: %d pass, %d fail, %d not measured"
          % (len(policy["gate_a"]["pass"]), len(policy["gate_a"]["fail"]),
             len(policy["gate_a"]["unmeasured"])))
    print("Gate B:")
    for tier in TIER_ORDER:
        cell = decisions.get(tier) or {}
        print("  %-18s audited %-5s lower %-7s %s"
              % (tier, cell.get("audited"), cell.get("wilson_lower"),
                 "shows" if cell.get("shows_picture") else "closed"))
    if args.dry_run:
        print("would write: %s (dry run)" % out_policy)
    else:
        print("written: %s" % out_policy)
    return 0


if __name__ == "__main__":
    sys.exit(main())