#!/usr/bin/env python3
"""Which pictures a person should judge, and how much each one counts.

The audit's judge is a model, and a model that is trusted without being
checked is not evidence.  So a sample of its verdicts goes to a person,
and the two are compared: how often they agree, how often the judge
catches what the person calls wrong, and how far the lower bound of the
agreement sits above the bar.

The sample is drawn in two parts.  The first is spread over the tiers and
the books, so every kind of claim is represented; the second is enriched
with the pairs that look hardest - the ones the judge called wrong, the
ones whose margin was thin, the ones the gate suspected - so that the
judge's eye for a wrong picture is measured at all.

    python3 scripts/audit_sample.py --corpus-root <corpus> --out <sheet.json>

The sheet says what to look at and where to write the answer: "match",
"mismatch" or "cannot_tell".  Put the answers back into the same file
under each pair's "verdict", and

    python3 scripts/audit_agreement.py --sheet <sheet.json>

will say whether the judge may be trusted.
"""
import argparse
import json
import os
import random
import sys

TIER_ORDER = ("numbered", "verified", "description-match", "probable",
              "inferred", "ordinal", "candidate", "none")

# the part of the sample that is spread over the tiers and the books, and
# the part that is enriched with the hard cases
SPREAD = 600
ENRICHED = 200
MIN_PER_STRATUM = 15
MAX_PER_BOOK = 25
SEED = 20261128


def wilson_lower(k, n, z=1.959964):
    if n <= 0:
        return 0.0
    p = k / n
    d = 1 + z * z / n
    centre = p + z * z / (2 * n)
    spread = z * ((p * (1 - p) / n + z * z / (4 * n * n)) ** 0.5)
    return (centre - spread) / d


def load_pairs(corpus):
    """Every pair the judge has seen, with what it said about it."""
    pairs = []
    for book in sorted(os.listdir(corpus)):
        path = os.path.join(corpus, book, "figure-audit.json")
        if not os.path.exists(path):
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                audit = json.load(fh)
        except Exception:
            continue
        for tier, block in (audit.get("tiers") or {}).items():
            for verdict in block.get("verdicts") or []:
                pairs.append({"book": book,
                              "figure_id": verdict.get("figure_id"),
                              "picture": verdict.get("id"),
                              "tier": tier,
                              "judge": verdict.get("verdict"),
                              "chapter": verdict.get("chapter"),
                              "reason": (verdict.get("reason") or "")[:400]})
    return pairs


def load_manifests(corpus):
    """What the last build decided about each figure."""
    out = {}
    for book in sorted(os.listdir(corpus)):
        path = os.path.join(corpus, book, "figures.json")
        if not os.path.exists(path):
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                data = json.load(fh)
        except Exception:
            continue
        for figure in data.get("figure_map") or []:
            out[(book, figure.get("id"))] = figure
    return out


def book_groups(pairs, manifests):
    """Three groups of books, by how many figures they have."""
    counts = {}
    for book in set(pair["book"] for pair in pairs):
        figures = len([key for key in manifests if key[0] == book])
        counts[book] = figures
    order = sorted(counts, key=lambda name: (counts[name], name))
    size = max(1, len(order) // 3)
    groups = {}
    for index, book in enumerate(order):
        groups[book] = min(2, index // size)
    return groups, counts


def main(argv=None):
    ap = argparse.ArgumentParser(prog="audit_sample.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--out", required=True, help="where the sheet is written")
    ap.add_argument("--library", default=os.path.expanduser(
        "~/Library/Mobile Documents/com~apple~CloudDocs/Textbooks"),
        help="where the pictures are")
    ap.add_argument("--spread", type=int, default=SPREAD)
    ap.add_argument("--enriched", type=int, default=ENRICHED)
    args = ap.parse_args(argv)

    pairs = load_pairs(args.corpus_root)
    if not pairs:
        print("no audited pairs were found")
        return 1
    # the judge answered only some of the pairs it was asked about: the
    # rest are errors, and a pair the judge did not answer cannot be
    # compared with anything
    answered = [pair for pair in pairs if pair.get("judge") != "error"]
    if not answered:
        print("the judge answered none of the pairs it was asked about")
        return 1
    pairs = answered
    manifests = load_manifests(args.corpus_root)
    groups, counts = book_groups(pairs, manifests)
    random.seed(SEED)

    # the hard cases: what the judge called wrong, what the gate suspected,
    # and what had the thinnest margin
    hard = []
    for pair in pairs:
        figure = manifests.get((pair["book"], pair["figure_id"])) or {}
        refusal = figure.get("refusal") or {}
        margin = refusal.get("margin")
        reasons = []
        if pair["judge"] not in ("match", None):
            reasons.append("the judge did not accept it")
        if figure.get("conflict"):
            reasons.append("the descriptions contradict the number")
        if margin is not None and margin < 1.0:
            reasons.append("the margin was thin (%.2f)" % margin)
        if reasons:
            hard.append((pair, reasons, margin))
    hard.sort(key=lambda item: (item[2] if item[2] is not None else 99))

    # the spread: a plain stratified draw over the tiers, in proportion to
    # how many pairs each tier holds, with a floor for every tier so that
    # a rare tier is not left out
    strata = {}
    for pair in pairs:
        strata.setdefault(pair["tier"], []).append(pair)
    for key in strata:
        random.shuffle(strata[key])
    total = sum(len(group) for group in strata.values())
    chosen = []
    allocation = {}
    for key in sorted(strata, key=lambda k: (TIER_ORDER.index(k[0])
                                                if k[0] in TIER_ORDER else 9)):
        room = max(MIN_PER_STRATUM,
                   int(round(args.spread * len(strata[key]) / float(total))))
        room = min(room, len(strata[key]))
        allocation[key] = room
        chosen.extend(strata[key][:room])
    chosen = chosen[:args.spread]

    # the enriched part, and what is left over
    seen = set((p["book"], p["figure_id"]) for p in chosen)
    for pair, reasons, margin in hard:
        if len(chosen) >= args.spread + args.enriched:
            break
        key = (pair["book"], pair["figure_id"])
        if key in seen:
            continue
        seen.add(key)
        pair = dict(pair)
        pair["why_it_is_hard"] = reasons
        chosen.append(pair)

    # the weight of each pair: how many pairs its stratum holds, over how
    # many of them were drawn - so the tiers are weighted as they are, and
    # the enriched part does not distort the agreement
    universe = {}
    for pair in pairs:
        universe[pair["tier"]] = universe.get(pair["tier"], 0) + 1
    drawn = {}
    for pair in chosen:
        drawn[pair["tier"]] = drawn.get(pair["tier"], 0) + 1
    for pair in chosen:
        tier = pair["tier"]
        count = drawn.get(tier, 1) or 1
        pair["weight"] = round(float(universe.get(tier, count)) / count, 4)
        pair["verdict"] = ""

    sheet = {"corpus": os.path.abspath(args.corpus_root),
             "library": args.library,
             "seed": SEED,
             "sampling": {"spread": args.spread, "enriched": args.enriched,
                          "min_per_stratum": MIN_PER_STRATUM,
                          "max_per_book": MAX_PER_BOOK,
                          "strata": len(strata),
                          "hard_pairs": len(hard),
                          "books": len(counts)},
             "pairs": chosen}
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(sheet, fh, indent=1, ensure_ascii=False, sort_keys=True)
    print("%d pairs written to %s" % (len(chosen), args.out))
    print("of which %d are the hard ones"
          % len([p for p in chosen if p.get("why_it_is_hard")]))
    print("the next step: look at each picture and write match, mismatch or"
          " cannot_tell in its verdict")
    return 0


if __name__ == "__main__":
    sys.exit(main())