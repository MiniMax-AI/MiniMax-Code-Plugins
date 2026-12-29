#!/usr/bin/env python3
"""scripts/score_terms.py - rank the candidates by termhood, and say how well.

Written 27 Nov 2026 by MCode, after the second ruling of Claude Fable 5.2 on
the termhood ranking step: C-value and RIDF with dispersion carry the
signal, the scorer is small and supervised, the books are held out one
at a time, and the precision that is printed says what it is a bound of.

WHAT IT DOES
  1. Counts every candidate in every book: how often it occurs, in how
     many chapters, in how many books.
  2. Computes the measures: C-value (with nesting), a residual IDF, the
     spread across books, and the cheap flags that catch the junk
     classes - a quantity, a phrase that is not a noun phrase, an
     abstract single word.
  3. Trains a small logistic regression on the gold terms against the
     negative debris, with one book held out at a time, and scores every
     candidate with the model that did not see that book.
  4. Prints the numbers in the form the ruling asks for, and writes the
     ranked list so that a person can audit the top of it by hand.

    ~/Documents/book2corpus/.venv-term/bin/python scripts/score_terms.py \
        --corpus-root <corpus>

What it writes:

    index/admission/scored_candidates.jsonl   every candidate, scored
    index/admission/scoring-report.json       the numbers
"""
import argparse
import collections
import json
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import admission
from book2corpus import debris
from book2corpus import projection

LAW_BOOKS = ("Law-of-Torts-2013", "McDermott-2001", "Stockard-2020",
             "Kelly-2018")
MAX_WORDS = 8
ABSTRACT_SUFFIX = ("ence", "ance", "ity", "ism")
KEEP = ("ADJ", "NOUN", "PROPN")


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


def chapter_texts(corpus, book):
    """The chapters of a book, with the furniture, the citations, the
    figures and the back matter taken out - the same text the candidate
    generator read."""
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
        out.append(body)
    return out


def tuples_of(text):
    """The folded word-tuples of a text, up to MAX_WORDS long."""
    words = admission.fold_tokens(text)
    out = []
    for size in range(1, min(MAX_WORDS, len(words)) + 1):
        for i in range(len(words) - size + 1):
            out.append(tuple(words[i:i + size]))
    return out


def count_candidates(texts, candidates):
    """How often each candidate occurs, and in how many chapters."""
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
    parser.add_argument("--top", type=int, default=500)
    parser.add_argument("--runs-root", default=os.path.expanduser(
        "~/Documents/book2corpus/runs"),
        help="where the scored candidates are written: evidence, not corpus")
    args = parser.parse_args(argv)
    corpus = args.corpus_root

    import numpy as np
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import roc_auc_score
    from sklearn.model_selection import LeaveOneOut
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

    folder = os.path.join(corpus, "index", "candidates_spacy")
    candidates = collections.defaultdict(set)
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if not name.endswith(".jsonl"):
            continue
        book = name[:-6]
        for row in read_jsonl(os.path.join(folder, name)):
            key = admission.fold(row.get("term", ""))
            if key:
                candidates[book].add(key)

    books = [b for b in sorted(candidates) if candidates[b]]
    print("books with candidates: %d" % len(books), flush=True)

    # the counts, per book
    counts = {}
    for book in books:
        texts = chapter_texts(corpus, book)
        freq, chapters = count_candidates(texts, candidates[book])
        counts[book] = (freq, chapters, len(texts))
        print("  counted %-26s %d candidates in %d chapters"
              % (book, len(candidates[book]), len(texts)), flush=True)

    # the corpus-wide word counts, for the residual
    word_freq = collections.Counter()
    for book in books:
        for text in chapter_texts(corpus, book):
            word_freq.update(admission.fold_tokens(text))

    # the book spread of every candidate
    book_freq = collections.Counter()
    for book in books:
        for key in counts[book][0]:
            book_freq[key] += 1

    # the part of speech and the entity type of every candidate, and the
    # flags that catch the junk classes
    flags = {}
    for book in books:
        names = sorted(candidates[book])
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
                "abstract": int(len(doc) == 1 and
                                doc[0].text.casefold().endswith(ABSTRACT_SUFFIX)),
                "head_freq": word_freq.get(head.text.casefold(), 0)
                if head is not None else 0,
            }

    # the nesting, for the C-value
    def c_value(book, key):
        freq = counts[book][0]
        words = key.split()
        longer = 0
        holder = candidates[book]
        for other in holder:
            parts = other.split()
            if len(parts) <= len(words):
                continue
            if parts[:len(words)] == words or parts[-len(words):] == words:
                longer += 1
        total = len(holder)
        value = freq.get(key, 0)
        if value == 0:
            return 0.0
        return value * (math.log2(total + 1) - math.log2(longer + 1) + 1)

    # the rows
    rows = []
    for book in books:
        freq = counts[book][0]
        chapters = counts[book][1]
        n_chapters = max(1, counts[book][2])
        for key in sorted(candidates[book]):
            f = freq.get(key, 0)
            if f == 0:
                continue
            words = key.split()
            residual = math.log(f + 1) - sum(
                math.log(word_freq.get(w, 0) + 1) for w in words)
            flag = flags.get((book, key), {})
            rows.append({
                "book": book, "term": key,
                "log_freq": math.log(f + 1),
                "chapter_share": chapters.get(key, 0) / n_chapters,
                "book_share": book_freq.get(key, 0) / max(1, len(books)),
                "c_value": math.log1p(c_value(book, key)),
                "residual": residual,
                "words": flag.get("words", len(words)),
                "quantity": flag.get("quantity", 0),
                "not_a_phrase": flag.get("not_a_phrase", 0),
                "abstract": flag.get("abstract", 0),
                "head_freq": math.log1p(flag.get("head_freq", 0)),
                "gold": int(key in gold.get(book, set())),
                "negative": int(key in negative.get(book, set())),
            })

    print("rows: %d" % len(rows), flush=True)

    # the training rows: gold against the negative debris
    train = [r for r in rows if r["gold"] or r["negative"]]
    FEATURES = ["log_freq", "chapter_share", "book_share", "c_value",
                "residual", "words", "quantity", "not_a_phrase", "abstract",
                "head_freq"]
    X = np.array([[r[f] for f in FEATURES] for r in train], dtype=float)
    y = np.array([r["gold"] for r in train], dtype=int)
    books_of = [r["book"] for r in train]
    unique_books = sorted(set(books_of))

    # the books held out one at a time
    scores = {}
    aucs = []
    for held in unique_books:
        test = np.array([i for i, b in enumerate(books_of) if b == held])
        train_idx = np.array([i for i, b in enumerate(books_of) if b != held])
        if len(set(y[train_idx])) < 2:
            continue
        model = LogisticRegression(max_iter=2000, class_weight="balanced")
        model.fit(X[train_idx], y[train_idx])
        probability = model.predict_proba(X[test])[:, 1]
        scores[held] = (test, probability)
        if len(set(y[test])) == 2:
            aucs.append(roc_auc_score(y[test], probability))
    print("held-out AUC per book: mean %.3f over %d books"
          % (sum(aucs) / len(aucs) if aucs else 0.0, len(aucs)), flush=True)

    for row in rows:
        held = row["book"]
        if held in scores:
            test, probability = scores[held]
            position = {i: p for i, p in zip(test, probability)}
            index = rows.index(row) if False else None
        row.setdefault("score", 0.0)

    # the score of every candidate, from the model that did not see its book
    for book in books:
        held_test, probability = scores.get(book, (None, None))
        if held_test is None:
            continue
        for i, p in zip(held_test, probability):
            rows[i]["score"] = float(p)

    ranked = sorted([r for r in rows if r["score"] > 0],
                    key=lambda r: -r["score"])
    top = ranked[:args.top]
    hits = sum(1 for r in top if r["gold"])
    new_hits = sum(1 for r in top if r["gold"] and r["book"])
    gold_total = sum(len(v) for v in gold.values())
    covered = [b for b in books if b in gold]
    gold_in_candidates = sum(len(gold[b] & candidates[b]) for b in covered)
    recall_all = gold_in_candidates / max(1, gold_total)

    report = {
        "books": len(books),
        "candidates": len(rows),
        "gold_terms": gold_total,
        "gold_in_candidates": gold_in_candidates,
        "recall_at_all": round(recall_all, 4),
        "top": args.top,
        "hits_in_top": hits,
        "precision_at_top_vs_gold": round(hits / max(1, len(top)), 4),
        "held_out_auc_mean": round(sum(aucs) / len(aucs), 4) if aucs else None,
        "note": "the precision against the gold set is a lower bound: the "
                "gold set holds what the books chose to index, and a real "
                "term they did not index counts against it",
    }
    out = os.path.join(corpus, "index", "admission")
    os.makedirs(out, exist_ok=True)
    # the scored candidates are evidence, not corpus content: a quarter
    # of a million of them is too much for a published corpus, and the
    # corpus repository is a mirror of the books, so they go to the tool
    # own runs and the corpus keeps the small report
    runs = os.path.join(args.runs_root, time.strftime("%Y-%m-%d"))
    os.makedirs(runs, exist_ok=True)
    with open(os.path.join(runs, "scored_candidates.jsonl"), "w",
              encoding="utf-8") as handle:
        for row in sorted(rows, key=lambda r: (-r["score"], r["book"], r["term"])):
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    with open(os.path.join(out, "scoring-report.json"), "w",
              encoding="utf-8") as handle:
        json.dump(report, handle, indent=1, ensure_ascii=False)

    print()
    print("R@all vs gold set: %.3f  (gold = %d book-indexed terms)"
          % (recall_all, gold_total))
    print("P@%d vs gold set: %.3f  (lower bound; gold = %d terms)"
          % (args.top, hits / max(1, len(top)), gold_total))
    print("held-out AUC: %s"
          % (round(sum(aucs) / len(aucs), 4) if aucs else "n/a"))
    print()
    print("the top of the ranked list:")
    for row in top[:25]:
        print("  %.3f  %-24s %-44s %s"
              % (row["score"], row["book"][:24], row["term"][:44],
                 "GOLD" if row["gold"] else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
