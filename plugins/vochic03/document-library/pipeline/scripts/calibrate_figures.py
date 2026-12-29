#!/usr/bin/env python3
"""Measure the matcher's thresholds against blocks that are already known.

A threshold that is a guess is a threshold that will be wrong somewhere.
The blocks a page key or a figure number already resolves give an answer
that does not depend on the threshold: the picture the key names is the
right one.  Those blocks are the yardstick.

What this measures:
  * the description rule - when it fires, how often it names that same
    picture (precision), and how many of the known blocks it reaches
    (recall), once the catalogue's duplicate extractions are collapsed
  * the caption rule - measured only on blocks a *number* resolved, so
    the caption is not scored against itself
  * the precision by pool type, because a page pool and a chapter pool
    are not the same kind of question
  * the page numbering - how often the catalogue's PDF page carries the
    printed page the notes give

    python3 scripts/calibrate_figures.py --corpus-root <corpus> --library <library>
"""
import argparse
import collections
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import figures, notes


def load_records(library):
    records = collections.defaultdict(list)
    index = os.path.join(library, notes.FIGURE_INDEX + ".jsonl")
    with open(index, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            record = json.loads(line)
            records[record.get("book", "")].append(record)
    return records


def book_blocks(book_dir):
    blocks = []
    for path in sorted(glob.glob(os.path.join(book_dir, "chapters", "**", "*.md"),
                                 recursive=True)):
        parsed = notes.parse_chapter(path)
        stem = os.path.splitext(os.path.basename(path))[0]
        for block in parsed["blocks"]:
            block["stem"] = stem
        blocks.extend(parsed["blocks"])
    return blocks


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--library", required=True)
    args = parser.parse_args()
    library = os.path.abspath(os.path.expanduser(args.library))
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    records = load_records(library)

    known = []
    page_agreement = collections.Counter()
    page_totals = collections.Counter()
    for book in sorted(records):
        book_dir = os.path.join(corpus, book)
        if not os.path.isdir(book_dir):
            continue
        blocks = book_blocks(book_dir)
        matcher = figures.Matcher(blocks, records[book], library)
        matcher.pass_number({"pdf-page", "printed-page"})
        matcher.pass_caption({"pdf-page", "printed-page"})
        matcher.pass_number({"chapter", "book"})
        matcher.pass_caption({"chapter", "book"})
        for block in matcher.figures:
            label = figures.norm(block.get("page") or "")
            if label and label not in figures.GENERIC_PAGE:
                page_totals[book] += 1
                if any(figures.norm(r.get("printed_page") or "") == label
                       for r in block["_pool"]):
                    page_agreement[book] += 1
            if block.get("tier") in ("numbered", "verified"):
                known.append((book, block, block["image"], block["_pool"],
                              block["_key"], block.get("tier")))

    print("known blocks (a key resolved them): %d" % len(known))
    print()
    print("page numbering: the catalogue's PDF page carries the notes' page label")
    print("%-30s %8s %8s %8s" % ("book", "blocks", "agree", "share"))
    for book in sorted(page_totals):
        total = page_totals[book]
        agree = page_agreement[book]
        print("%-30s %8d %8d %7.1f%%" % (book, total, agree, 100.0 * agree / total))
    total = sum(page_totals.values())
    agree = sum(page_agreement.values())
    print("%-30s %8d %8d %7.1f%%" % ("ALL", total, agree, 100.0 * agree / (total or 1)))
    print()

    # --- the description rule, with the duplicates collapsed -----------
    scores = []
    matchers = {}
    for book, block, truth, pool, key, tier in known:
        matcher = matchers.get(book)
        if matcher is None:
            matcher = matchers[book] = figures.Matcher([], records[book], library)
        score, top, second, rival = matcher.top_two(block, pool)
        collapsed = bool(second > figures.DESCRIPTION_LO
                         and top is not None and rival is not None
                         and matcher.same_picture(top, rival))
        scores.append({
            "book": book, "key": key, "tier": tier,
            "truth": truth.get("id"),
            "top": top.get("id") if top else None,
            "top_score": score, "second": second,
            "collapsed": bool(collapsed),
            "correct": bool(top and top.get("id") == truth.get("id")),
        })
    print("description rule, precision and recall over the known blocks")
    print("%6s %6s %7s %8s %8s %8s" % ("HI", "LO", "fires", "correct", "prec", "recall"))
    for hi in (0.80, 0.85, 0.90):
        for lo in (0.15, 0.20, 0.30):
            fired = [s for s in scores if s["top_score"] >= hi and s["second"] <= lo]
            correct = [s for s in fired if s["correct"]]
            print("%6.2f %6.2f %7d %8d %8.4f %8.3f"
                  % (hi, lo, len(fired), len(correct),
                     len(correct) / float(len(fired) or 1),
                     len(correct) / float(len(scores) or 1)))
    print()
    print("the same, with byte-identical pictures collapsed into one rival")
    for hi in (0.80, 0.85, 0.90):
        for lo in (0.15, 0.20, 0.30):
            fired = [s for s in scores if s["top_score"] >= hi
                     and (s["second"] <= lo or s["collapsed"])]
            correct = [s for s in fired if s["correct"]]
            print("%6.2f %6.2f %7d %8d %8.4f %8.3f"
                  % (hi, lo, len(fired), len(correct),
                     len(correct) / float(len(fired) or 1),
                     len(correct) / float(len(scores) or 1)))
    print()
    print("precision by pool type, at HI 0.85 / LO 0.20 with the collapse")
    for key in ("pdf-page", "printed-page", "chapter", "book"):
        subset = [s for s in scores if s["key"] == key]
        fired = [s for s in subset if s["top_score"] >= 0.85
                 and (s["second"] <= 0.20 or s["collapsed"])]
        correct = [s for s in fired if s["correct"]]
        print("   %-14s known %5d  fires %5d  correct %5d  precision %.4f"
              % (key, len(subset), len(fired), len(correct),
                 len(correct) / float(len(fired) or 1)))
    print()
    print("the caption rule, measured only on blocks a number resolved")
    cap = []
    for book, block, truth, pool, key, tier in known:
        if tier != "numbered" or not block["_caption_tokens"]:
            continue
        matcher = matchers[book]
        best, best_score = None, 0.0
        for record in pool:
            printed = record.get("caption_clean") or record.get("caption") or ""
            if not printed:
                continue
            score = figures.jaccard(block["_caption_tokens"], figures.tokens(printed))
            if score > best_score:
                best_score, best = score, record
        cap.append((best_score, bool(best and best.get("id") == truth.get("id"))))
    for th in (0.30, 0.40, 0.50, 0.60, 0.70, 0.80):
        fired = [c for c in cap if c[0] >= th]
        ok = [c for c in fired if c[1]]
        print("   >=%.2f fires %5d correct %5d precision %.4f"
              % (th, len(fired), len(ok), len(ok) / float(len(fired) or 1)))
    print()
    print("the description rule's disagreements at HI 0.85, for eyes")
    shown = 0
    for s in scores:
        if s["top_score"] >= 0.85 and not s["correct"]:
            print("   %-24s key=%-12s tier=%-10s truth=%s top=%s truth_sim=%.2f top_sim=%.2f"
                  % (s["book"], s["key"], s["tier"], s["truth"], s["top"],
                     0.0, s["top_score"]))
            shown += 1
            if shown >= 12:
                break
    json.dump(scores, open("/tmp/calibration-scores.json", "w"), indent=1)
    print()
    print("written: /tmp/calibration-scores.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
