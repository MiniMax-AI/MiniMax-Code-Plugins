#!/usr/bin/env python3
"""scripts/measure_termhood.py - do the classical measures earn their place?

Written 27 Nov 2026 by MCode, after the second ruling of Claude Fable 5.2:
the measures are features and not a replacement, the books are held out one
at a time, and the precision that is printed says what it is a bound of.

THE EXPERIMENT
  1. Each measure alone: rank the terms it found and ask how many of the
     gold terms are in the top fifty, the top hundred and the top five
     hundred, and how many of the top hundred are gold.  A measure that
     cannot find the gold terms by itself is no use as a feature.
  2. The scorer, with and without the measure columns, one book held out
     at a time: the average precision and the recall at a hundred, and a
     paired bootstrap over the books to say whether the difference is
     more than noise.

    ~/Documents/book2corpus/.venv-term/bin/python scripts/measure_termhood.py \
        --corpus-root <corpus>

What it writes:

    index/admission/termhood-report.json   the numbers
    index/admission/termhood-review.jsonl  the top of the list, for a person
"""
import argparse
import collections
import json
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import admission
from book2corpus import debris
from book2corpus import projection

MAX_WORDS = 8
ALGORITHMS = ["cvalue", "ncvalue", "ridf", "tfidf", "weirdness", "chisquare",
              "rake", "basic"]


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


def clean_chapters(corpus, book):
    folder = os.path.join(corpus, book, "chapters")
    out = []
    if not os.path.isdir(folder):
        return out
    for name in sorted(os.listdir(folder)):
        if not name.lower().endswith(".md"):
            continue
        if projection.excluded_chapter(name, name):
            continue
        with open(os.path.join(folder, name), encoding="utf-8",
                  errors="replace") as handle:
            body = handle.read()
        lines = []
        for line in body.split("\n"):
            if projection.excluded_chapter(line, line):
                break
            lines.append(line)
        text = debris.clean("\n".join(lines))
        if len(text.split()) > 40:
            out.append(text)
    return out


def tuples_of(text):
    words = admission.fold_tokens(text)
    out = []
    for size in range(1, min(MAX_WORDS, len(words)) + 1):
        for i in range(len(words) - size + 1):
            out.append(tuple(words[i:i + size]))
    return out


def count_candidates(texts, candidates):
    freq = collections.Counter()
    chapters = collections.Counter()
    for text in texts:
        seen = set()
        for tup in tuples_of(text):
            key = " ".join(tup)
            if key in candidates:
                freq[key] += 1
                seen.add(key)
        for key in seen:
            chapters[key] += 1
    return freq, chapters


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--top", type=int, default=100)
    parser.add_argument("--bootstrap", type=int, default=2000)
    args = parser.parse_args(argv)
    corpus = args.corpus_root

    import numpy as np
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import average_precision_score
    import spacy
    nlp = spacy.load("en_core_web_sm")

    gold = collections.defaultdict(set)
    for row in read_jsonl(os.path.join(corpus, "index", "gold", "terms.jsonl")):
        gold[row.get("book", "")].add(admission.fold(row.get("term", "")))

    negative = collections.defaultdict(set)
    for row in read_jsonl(os.path.join(corpus, "index", "terms_rejected.jsonl")):
        book = row.get("book", "")
        key = admission.fold(row.get("term", ""))
        if key and key not in gold.get(book, set()):
            negative[book].add(key)

    mine = collections.defaultdict(set)
    folder = os.path.join(corpus, "index", "candidates_spacy")
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if not name.endswith(".jsonl"):
            continue
        book = name[:-6]
        for row in read_jsonl(os.path.join(folder, name)):
            key = admission.fold(row.get("term", ""))
            if key:
                mine[book].add(key)

    jate = collections.defaultdict(dict)
    folder = os.path.join(corpus, "index", "admission", "jate")
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if not name.endswith(".json"):
            continue
        book = name[:-5]
        with open(os.path.join(folder, name), encoding="utf-8") as handle:
            payload = json.load(handle)
        scores = {}
        for algorithm, terms in payload.items():
            for row in terms:
                key = admission.fold(row.get("term", ""))
                if not key:
                    continue
                scores.setdefault(key, {})[algorithm] = float(
                    row.get("score", 0.0))
        jate[book] = scores

    books = sorted(set(mine) | set(jate))
    books = [b for b in books if gold.get(b)]
    print("books with a gold set and candidates: %d" % len(books), flush=True)

    universe = {}
    for book in books:
        terms = set(jate.get(book, {})) | set(mine.get(book, set()))
        terms |= gold.get(book, set())
        universe[book] = terms

    counts = {}
    word_freq = collections.Counter()
    for book in books:
        texts = clean_chapters(corpus, book)
        freq, chapters = count_candidates(texts, universe[book])
        counts[book] = (freq, chapters, len(texts))
        for text in texts:
            word_freq.update(admission.fold_tokens(text))
        print("  counted %-24s %d terms" % (book, len(universe[book])),
              flush=True)

    book_freq = collections.Counter()
    for book in books:
        for key in counts[book][0]:
            book_freq[key] += 1

    flags = {}
    for book in books:
        names = sorted(universe[book])
        for doc in nlp.pipe(names, batch_size=256):
            key = admission.fold(doc.text)
            head = doc[-1] if doc else None
            flags[(book, key)] = {
                "words": len(doc),
                "quantity": int(head is not None and head.ent_type_ in
                                ("QUANTITY", "PERCENT", "TIME", "DATE",
                                 "MONEY", "CARDINAL"))
                or int(any(t.like_num for t in doc)),
                "not_a_phrase": int(any(t.pos_ in ("DET", "ADP", "CCONJ",
                                                   "PRON", "VERB", "AUX")
                                        for t in doc)),
                "abstract": int(len(doc) == 1 and doc[0].text.casefold()
                                .endswith(("ence", "ance", "ity", "ism"))),
                "head_freq": word_freq.get(head.text.casefold(), 0)
                if head is not None else 0,
            }

    # the candidates indexed by their first word, so that the nesting
    # count does not walk the whole book for every candidate: a book with
    # fifty thousand candidates would be a billion comparisons
    by_head = {}
    for book in books:
        index = {}
        for term in universe[book]:
            parts = term.split()
            if parts:
                index.setdefault(parts[0], []).append(parts)
        by_head[book] = index

    def c_value(book, key):
        freq = counts[book][0]
        words = key.split()
        longer = 0
        for parts in by_head[book].get(words[0], ()):
            if len(parts) <= len(words):
                continue
            if parts[:len(words)] == words or parts[-len(words):] == words:
                longer += 1
        value = freq.get(key, 0)
        if value == 0:
            return 0.0
        return value * (math.log2(len(universe[book]) + 1)
                        - math.log2(longer + 1) + 1)

    rows = []
    for book in books:
        freq = counts[book][0]
        chapters = counts[book][1]
        n_chapters = max(1, counts[book][2])
        for key in sorted(universe[book]):
            f = freq.get(key, 0)
            words = key.split()
            flag = flags.get((book, key), {})
            row = {
                "book": book, "term": key,
                "log_freq": math.log(f + 1),
                "chapter_share": chapters.get(key, 0) / n_chapters,
                "book_share": book_freq.get(key, 0) / max(1, len(books)),
                "c_value": math.log1p(c_value(book, key)),
                "residual": math.log(f + 1) - sum(
                    math.log(word_freq.get(w, 0) + 1) for w in words),
                "words": flag.get("words", len(words)),
                "quantity": flag.get("quantity", 0),
                "not_a_phrase": flag.get("not_a_phrase", 0),
                "abstract": flag.get("abstract", 0),
                "head_freq": math.log1p(flag.get("head_freq", 0)),
                "gold": int(key in gold.get(book, set())),
                "negative": int(key in negative.get(book, set())),
            }
            for algorithm in ALGORITHMS:
                value = jate.get(book, {}).get(key, {}).get(algorithm)
                row["jate_" + algorithm] = (math.log1p(value)
                                             if value and value > 0 else 0.0)
            rows.append(row)

    CHEAP = ["log_freq", "chapter_share", "book_share", "c_value",
             "residual", "words", "quantity", "not_a_phrase", "abstract",
             "head_freq"]
    JATE = ["jate_" + a for a in ALGORITHMS
            if any(row.get("jate_" + a, 0) > 0 for row in rows)]

    print()
    print("=== each measure alone, against the gold set ===")
    print("%-12s %8s %8s %8s %8s" % ("measure", "R@50", "R@100", "R@500",
                                     "P@100"))
    solo = {}
    for algorithm in ALGORITHMS:
        column = "jate_" + algorithm
        if column not in JATE:
            continue
        hits50 = hits100 = hits500 = top100 = total_gold = 0
        for book in books:
            terms = gold.get(book, set())
            total_gold += len(terms)
            ranked = sorted(
                [r for r in rows if r["book"] == book and r[column] > 0],
                key=lambda r: -r[column])
            hits50 += len(terms & {r["term"] for r in ranked[:50]})
            hits100 += len(terms & {r["term"] for r in ranked[:100]})
            hits500 += len(terms & {r["term"] for r in ranked[:500]})
            top100 += len(terms & {r["term"] for r in ranked[:100]})
        solo[algorithm] = {
            "recall_at_50": hits50 / max(1, total_gold),
            "recall_at_100": hits100 / max(1, total_gold),
            "recall_at_500": hits500 / max(1, total_gold),
            "precision_at_100": top100 / max(1, 100 * len(books)),
        }
        print("%-12s %7.1f%% %7.1f%% %7.1f%% %7.1f%%"
              % (algorithm, solo[algorithm]["recall_at_50"] * 100,
                 solo[algorithm]["recall_at_100"] * 100,
                 solo[algorithm]["recall_at_500"] * 100,
                 solo[algorithm]["precision_at_100"] * 100))

    train = [r for r in rows if r["gold"] or r["negative"]]
    X_cheap = np.array([[r[f] for f in CHEAP] for r in train], dtype=float)
    X_all = np.array([[r[f] for f in CHEAP + JATE] for r in train], dtype=float)
    y = np.array([r["gold"] for r in train], dtype=int)
    books_of = [r["book"] for r in train]
    unique_books = sorted(set(books_of))

    def evaluate(matrix):
        probabilities = np.zeros(len(train))
        for held in unique_books:
            test = np.array([i for i, b in enumerate(books_of) if b == held])
            keep = np.array([i for i, b in enumerate(books_of) if b != held])
            if len(set(y[keep])) < 2 or len(test) == 0:
                continue
            model = LogisticRegression(max_iter=3000, class_weight="balanced")
            model.fit(matrix[keep], y[keep])
            probabilities[test] = model.predict_proba(matrix[test])[:, 1]
        per_book = {}
        for book in unique_books:
            rows_here = [(r, p) for r, p in zip(train, probabilities)
                          if r["book"] == book]
            if not rows_here:
                continue
            labels = [r["gold"] for r, _ in rows_here]
            if len(set(labels)) < 2:
                continue
            scores = [p for _, p in rows_here]
            order = sorted(range(len(scores)), key=lambda i: -scores[i])
            hits = sum(labels[i] for i in order[:args.top])
            per_book[book] = {
                "average_precision": float(
                    average_precision_score(labels, scores)),
                "recall_at_top": hits / max(1, sum(labels)),
            }
        return probabilities, per_book

    prob_cheap, per_cheap = evaluate(X_cheap)
    prob_all, per_all = evaluate(X_all)

    def mean_of(per_book, key):
        values = [v[key] for v in per_book.values()]
        return sum(values) / len(values) if values else 0.0

    shared = sorted(set(per_cheap) & set(per_all))
    deltas = [per_all[b]["average_precision"] - per_cheap[b]["average_precision"]
              for b in shared]
    random.seed(20261127)
    wins = 0
    for _ in range(args.bootstrap):
        sample = [random.choice(deltas) for _ in deltas]
        if sum(sample) / len(sample) > 0:
            wins += 1
    bootstrap_share = wins / max(1, args.bootstrap)

    ranked = sorted(zip(train, prob_all), key=lambda rp: -rp[1])
    review = [{"book": r["book"], "term": r["term"],
               "score": round(float(p), 4), "judgement": ""}
              for r, p in ranked if not r["gold"]]

    gold_total = sum(len(gold.get(b, set())) for b in books)
    union_gold = sum(len(gold.get(b, set()) & universe[b]) for b in books)
    report = {
        "books": len(books),
        "gold_terms": gold_total,
        "gold_in_the_union": union_gold,
        "recall_at_all": round(union_gold / max(1, gold_total), 4),
        "measures_alone": solo,
        "without_the_measures": {
            "average_precision": round(mean_of(per_cheap, "average_precision"), 4),
            "recall_at_top": round(mean_of(per_cheap, "recall_at_top"), 4),
        },
        "with_the_measures": {
            "average_precision": round(mean_of(per_all, "average_precision"), 4),
            "recall_at_top": round(mean_of(per_all, "recall_at_top"), 4),
        },
        "paired_bootstrap_share_of_books_better": round(bootstrap_share, 4),
        "note": "the precision against the gold set is a lower bound: the gold "
                "set holds what the books chose to index, and a real term "
                "they did not index counts against it",
    }
    out = os.path.join(corpus, "index", "admission")
    with open(os.path.join(out, "termhood-report.json"), "w",
              encoding="utf-8") as handle:
        json.dump(report, handle, indent=1, ensure_ascii=False)
    with open(os.path.join(out, "termhood-review.jsonl"), "w",
              encoding="utf-8") as handle:
        for row in review[:400]:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")

    print()
    print("=== the scorer, one book held out at a time ===")
    print("R@all vs gold set: %.3f  (gold = %d terms, %d books)"
          % (union_gold / max(1, gold_total), gold_total, len(books)))
    print("without the measures: average precision %.3f, recall@%d %.3f"
          % (report["without_the_measures"]["average_precision"], args.top,
             report["without_the_measures"]["recall_at_top"]))
    print("with the measures:    average precision %.3f, recall@%d %.3f"
          % (report["with_the_measures"]["average_precision"], args.top,
             report["with_the_measures"]["recall_at_top"]))
    print("the measures win on %.1f%% of the books (paired bootstrap, %d draws)"
          % (bootstrap_share * 100, args.bootstrap))
    return 0


if __name__ == "__main__":
    sys.exit(main())
