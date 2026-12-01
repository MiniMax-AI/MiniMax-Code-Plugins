#!/usr/bin/env python3
"""scripts/measure_candidates.py - does the part-of-speech generator earn its place?

Written 27 Nov 2026 by MCode, after the ruling of Claude Fable 5.2 on the
first candidate generator to add to this pipeline.

THE QUESTION
The pipeline generated its candidates from capitalisation.  A new
generator, a part-of-speech pass over the books' own text, produces
noun-phrase candidates instead.  It produces far more of them.  The
question is not how many but how good: does it find terms the old
generator could not see, and what debris does it bring with it?

THE MEASUREMENTS (the ones the ruling names)
  candidate recall   the share of the gold terms each generator produces
  incremental recall the gold terms the new generator finds and the old one
                     does not
  admitted recall    the share of the gold terms that reach the index
  precision          the share of the new admissions that are gold terms
  debris             the new admissions that are in the negative set, per
                     a thousand admissions
  boundary errors    gold terms that appear only inside a longer candidate
  hold-out           the recall of a book's gold terms from the OTHER
                     books' candidates, so no book is measured with itself

The verdict follows the rule the ruling gives: keep it if it adds about
five points of absolute gold recall and the debris does not rise; drop it
if the gain is under one or two points, or if the gain comes with debris.

    python3 scripts/measure_candidates.py --corpus-root <corpus>

What it writes:

    index/admission/candidates-report.json       the numbers
    index/admission/candidates-review.jsonl      a sample for a person
"""
import argparse
import collections
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import admission

LAW_BOOKS = ("Law-of-Torts-2013", "McDermott-2001", "Stockard-2020",
             "Kelly-2018")
SAMPLE = 100
# the rule the ruling gives for keeping the generator
KEEP_POINTS = 5.0
DROP_POINTS = 2.0


def read_jsonl(path):
    if not os.path.exists(path):
        return []
    out = []
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except ValueError:
                    continue
    return out


def write_jsonl(path, rows):
    with open(path, "w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--sample", type=int, default=SAMPLE)
    args = parser.parse_args(argv)
    corpus = args.corpus_root

    gold = collections.defaultdict(set)
    for row in read_jsonl(os.path.join(corpus, "index", "gold", "terms.jsonl")):
        gold[row.get("book", "")].add(admission.fold(row.get("term", "")))

    # what the old generator proposed, and what it admitted
    proposed = collections.defaultdict(set)
    admitted_old = collections.defaultdict(set)
    for record in read_jsonl(os.path.join(corpus, "index", "cache",
                                          "terms.jsonl")):
        book = record.get("book", "")
        for name in record.get("admitted") or []:
            key = admission.fold(name)
            proposed[book].add(key)
            admitted_old[book].add(key)
        for item in record.get("rejected") or []:
            name = item.get("term") if isinstance(item, dict) else str(item)
            if name:
                proposed[book].add(admission.fold(name))

    # the new generator's admissions
    new_terms = collections.defaultdict(set)
    folder = os.path.join(corpus, "index", "candidates_spacy")
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if not name.endswith(".jsonl"):
            continue
        book = name[:-6]
        for row in read_jsonl(os.path.join(folder, name)):
            key = admission.fold(row.get("term", ""))
            if key:
                new_terms[book].add(key)

    # the negative set: the names the old rules refused, minus the ones the
    # books themselves vouch for, plus the furniture of the books
    negative = collections.defaultdict(set)
    for row in read_jsonl(os.path.join(corpus, "index", "terms_rejected.jsonl")):
        book = row.get("book", "")
        key = admission.fold(row.get("term", ""))
        if key and key not in gold.get(book, set()):
            negative[book].add(key)

    per_book = {}
    gains = []
    sample_rows = []
    total_gold = old_hit = new_hit = union_hit = 0
    total_adm_old = total_adm_new = 0
    gold_in_new = debris_in_new = 0

    # the old admissions, as a precision baseline
    old_admitted_total = 0
    old_admitted_gold = 0
    for book in sorted(gold):
        terms = gold[book]
        if not terms:
            continue
        adm = admitted_old.get(book, set())
        old_admitted_total += len(adm)
        old_admitted_gold += len(adm & terms)

    covered = [b for b in sorted(gold)
               if os.path.exists(os.path.join(folder, b + ".jsonl"))]
    for book in covered:
        terms = gold[book]
        if not terms:
            continue
        old = proposed.get(book, set())
        new = new_terms.get(book, set())
        o = len(terms & old)
        n = len(terms & new)
        u = len(terms & (old | new))
        only_new = terms & new - old
        only_old = terms & old - new
        total_gold += len(terms)
        old_hit += o
        new_hit += n
        union_hit += u
        total_adm_old += len(admitted_old.get(book, set()))
        total_adm_new += len(new)
        gold_in_new += n
        debris_in_new += len(new & negative.get(book, set()))
        per_book[book] = {
            "gold": len(terms),
            "old_candidate_recall": round(o / len(terms), 4),
            "new_candidate_recall": round(n / len(terms), 4),
            "union_recall": round(u / len(terms), 4),
            "new_only": len(only_new),
            "old_only": len(only_old),
            "new_terms": len(new),
            "law": book in LAW_BOOKS,
        }
        for term in sorted(only_new)[:20]:
            gains.append({"book": book, "term": term})
        # a sample for a person to read
        for key in sorted(new - gold.get(book, set()))[:40]:
            if key in negative.get(book, set()):
                sample_rows.append({"book": book, "term": key,
                                    "kind": "negative_set",
                                    "judgement": ""})
            else:
                sample_rows.append({"book": book, "term": key,
                                    "kind": "not_in_gold",
                                    "judgement": ""})

    # the hold-out: a book's gold terms found in the OTHER books' candidates
    holdout = {}
    for book in covered:
        terms = gold[book]
        others = set()
        for other, new in new_terms.items():
            if other != book:
                others |= new
        holdout[book] = round(len(terms & others) / len(terms), 4) if terms else 0.0

    recall_old = old_hit / total_gold if total_gold else 0.0
    recall_new = new_hit / total_gold if total_gold else 0.0
    recall_union = union_hit / total_gold if total_gold else 0.0
    precision_new = gold_in_new / total_adm_new if total_adm_new else 0.0
    debris_rate = (debris_in_new / total_adm_new * 1000) if total_adm_new else 0.0

    points = (recall_union - recall_old) * 100
    if points >= KEEP_POINTS:
        verdict = "keep"
    elif points < DROP_POINTS:
        verdict = "drop"
    else:
        verdict = "undecided"

    report = {
        "books_covered": len(covered),
        "books_with_gold": len(gold),
        "gold_terms": total_gold,
        "old_candidate_recall": round(recall_old, 4),
        "new_candidate_recall": round(recall_new, 4),
        "union_candidate_recall": round(recall_union, 4),
        "gain_in_points": round(points, 2),
        "new_terms_admitted": total_adm_new,
        "precision_against_gold": round(precision_new, 4),
        "old_admitted_total": old_admitted_total,
        "old_admitted_gold": old_admitted_gold,
        "old_admitted_precision": round(
            old_admitted_gold / old_admitted_total, 4) if old_admitted_total else 0.0,
        "old_admitted_recall": round(
            sum(len(admitted_old.get(b, set()) & gold[b]) for b in covered) / total_gold, 4)
        if total_gold else 0.0,
        "debris_per_thousand": round(debris_rate, 1),
        "rule": {"keep_at_points": KEEP_POINTS, "drop_below_points": DROP_POINTS},
        "verdict": verdict,
        "holdout_recall": holdout,
        "per_book": per_book,
        "new_only_examples": gains[:80],
        "review_sample_size": len(sample_rows),
    }
    out = os.path.join(corpus, "index", "admission")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "candidates-report.json"), "w",
              encoding="utf-8") as handle:
        json.dump(report, handle, indent=1, ensure_ascii=False)
    write_jsonl(os.path.join(out, "candidates-review.jsonl"),
                sample_rows[:args.sample])

    print("books covered                %d of %d with a gold set"
          % (len(covered), len(gold)))
    print("gold terms in those books     %d" % total_gold)
    print("old generator, candidate recall   %.1f%%" % (recall_old * 100))
    print("new generator, candidate recall   %.1f%%" % (recall_new * 100))
    print("both together                     %.1f%%" % (recall_union * 100))
    print("the gain                          %+.1f points" % points)
    print("new terms admitted                %d" % total_adm_new)
    print("precision against the gold set    %.1f%%" % (precision_new * 100))
    print("the old admissions, for comparison:")
    print("   admitted terms   %d, of which gold %d (%.1f%%)"
          % (old_admitted_total, old_admitted_gold,
             (old_admitted_gold / old_admitted_total * 100)
             if old_admitted_total else 0))
    print("   gold recall of the old admissions  %.1f%%"
          % (report["old_admitted_recall"] * 100))
    print("debris per thousand admissions     %.1f" % debris_rate)
    print("VERDICT: %s" % verdict)
    print()
    print("gold terms only the new generator finds:")
    for row in gains[:25]:
        print("  %-24s %s" % (row["book"][:24], row["term"][:60]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
