#!/usr/bin/env python3
"""Does the judge agree with a person?

The judge is a model, and a model that is trusted without being checked
is not evidence.  This reads the sheet the sampler wrote, once a person
has filled in the verdicts, and says three things:

  agreement      how often the judge and the person say the same thing,
                 weighted so that the enriched part of the sample does not
                 distort the answer, with the lower bound of that number
  sensitivity    of the pairs the person calls wrong, how many the judge
                 calls wrong too - a judge that says "yes" to everything
                 agrees with nobody but is no use
  kappa          the chance that two judges agree by accident, which is a
                 diagnostic and not a gate

The judge may be trusted when the lower bound of the agreement is at
least 0.95 and the lower bound of the sensitivity is at least 0.80 over
at least thirty pairs.

    python3 scripts/audit_agreement.py --sheet <sheet.json>
"""
import argparse
import json
import os
import sys

AGREEMENT_BAR = 0.95
SENSITIVITY_BAR = 0.80
MIN_SENSITIVITY = 30


def wilson_lower(k, n, z=1.959964):
    if n <= 0:
        return 0.0
    p = k / n
    d = 1 + z * z / n
    centre = p + z * z / (2 * n)
    spread = z * ((p * (1 - p) / n + z * z / (4 * n * n)) ** 0.5)
    return (centre - spread) / d


def kappa(pairs):
    """Cohen's kappa over the pairs both judged."""
    counts = {}
    for human, judge in pairs:
        counts[(human, judge)] = counts.get((human, judge), 0) + 1
    total = len(pairs)
    if not total:
        return 0.0
    humans = {}
    judges = {}
    for (human, judge), count in counts.items():
        humans[human] = humans.get(human, 0) + count
        judges[judge] = judges.get(judge, 0) + count
    same = sum(count for (human, judge), count in counts.items()
               if human == judge)
    chance = 0.0
    for label, count in humans.items():
        chance += (count / total) * (judges.get(label, 0) / total)
    if chance >= 1:
        return 1.0
    return (same / total - chance) / (1 - chance)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="audit_agreement.py")
    ap.add_argument("--sheet", required=True)
    args = ap.parse_args(argv)
    with open(args.sheet, encoding="utf-8") as fh:
        sheet = json.load(fh)
    pairs = sheet.get("pairs") or []
    labelled = [p for p in pairs if (p.get("verdict") or "").strip()]
    if not labelled:
        print("no pair has a verdict yet: the sheet is", args.sheet)
        print("%d pairs are waiting" % len(pairs))
        return 1
    # the pairs both could judge: "cannot_tell" is not a disagreement, and
    # a judge that failed says nothing at all
    RIGHT = ("match", "partial")
    judged = []
    for pair in labelled:
        human = (pair.get("verdict") or "").strip().lower()
        judge = (pair.get("judge") or "").strip().lower()
        if human not in RIGHT + ("mismatch",):
            continue
        if judge not in RIGHT + ("mismatch",):
            continue
        judged.append((pair, human, judge))
    if not judged:
        print("none of the verdicts can be compared")
        return 1
    def side(verdict):
        return "right" if verdict in RIGHT else "wrong"

    agree = [(p, h, j) for p, h, j in judged if side(h) == side(j)]
    weights = [float(p.get("weight") or 1.0) for p, _h, _j in judged]
    agree_weights = [float(p.get("weight") or 1.0) for p, _h, _j in agree]
    total_weight = sum(weights) or 1.0
    weighted = sum(agree_weights) / total_weight
    # the effective sample size of the weighted mean, so the lower bound
    # is not flattered by the weights
    square = sum(w * w for w in weights) or 1.0
    effective = (total_weight ** 2) / square
    lower = wilson_lower(weighted * effective, effective)
    # sensitivity: of the pairs the person calls wrong, how many the judge
    # calls wrong
    wrong = [(p, h, j) for p, h, j in judged if h == "mismatch"]
    caught = [(p, h, j) for p, h, j in wrong if j == "mismatch"]
    sensitivity = len(caught) / len(wrong) if wrong else 0.0
    sensitivity_lower = wilson_lower(len(caught), len(wrong)) if wrong else 0.0

    print("Judge against a person")
    print()
    print("| Measure | Value | Bar | Holds |")
    print("| --- | --- | --- | --- |")
    print("| Pairs in the sheet | %d | | |" % len(pairs))
    print("| Pairs labelled | %d | | |" % len(labelled))
    print("| Pairs both could judge | %d | | |" % len(judged))
    print("| Agreement | %.3f | | |" % weighted)
    print("| Agreement, lower bound | %.3f | %.2f | %s |"
          % (lower, AGREEMENT_BAR, "yes" if lower >= AGREEMENT_BAR else "no"))
    print("| Sensitivity | %.3f | | |" % sensitivity)
    print("| Sensitivity, lower bound | %.3f | %.2f | %s |"
          % (sensitivity_lower, SENSITIVITY_BAR,
             "yes" if (sensitivity_lower >= SENSITIVITY_BAR
                       and len(wrong) >= MIN_SENSITIVITY) else "no"))
    print("| Pairs a person called wrong | %d | %d | %s |"
          % (len(wrong), MIN_SENSITIVITY,
             "enough" if len(wrong) >= MIN_SENSITIVITY else "too few"))
    print("| Cohen's kappa | %.3f | | |" % kappa([(side(h), side(j)) for _p, h, j in judged]))
    print()
    # the judge's own error, written where the policy can correct for it
    right_pairs = [(p, h, j) for p, h, j in judged if h != "mismatch"]
    specificity = (len([1 for _p, _h, j in right_pairs if j != "mismatch"]) /
                   float(len(right_pairs))) if right_pairs else 0.0
    measured = {"agreement": round(weighted, 4), "lower_bound": round(lower, 4),
                "sensitivity": round(sensitivity, 4),
                "sensitivity_lower_bound": round(sensitivity_lower, 4),
                "specificity": round(specificity, 4),
                "judged": len(judged), "wrong_pairs": len(wrong),
                "labelled_by": (labelled[0].get("labelled_by") or "unknown"),
                "judge": (judged[0][0].get("judge_model") or "unknown")}
    out_path = os.path.splitext(args.sheet)[0] + "-judge-error.json"
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(measured, fh, indent=1, sort_keys=True)
    print("the judge's measured error is written to %s" % out_path)
    print()
    if lower < AGREEMENT_BAR:
        print("FAILED: the agreement does not reach the bar.")
        print("The judge is not certified: label more pairs, or judge the",
              "unreliable books by hand.")
        return 1
    if len(wrong) < MIN_SENSITIVITY:
        print("FAILED: too few pairs a person called wrong to measure the",
              "judge's eye for a wrong picture.")
        return 1
    if sensitivity_lower < SENSITIVITY_BAR:
        print("FAILED: the judge misses too many of the wrong pictures.")
        return 1
    print("The judge may be trusted on the books it has judged.")
    return 0


if __name__ == "__main__":
    sys.exit(main())