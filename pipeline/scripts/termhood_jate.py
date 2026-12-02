#!/usr/bin/env python3
"""scripts/termhood_jate.py - the classical measures, by JATE, on this corpus.

Written 27 Nov 2026 by MCode, after the ruling of Claude Fable 5.2 that
the classical measures are the ones to keep, that they are features and
not a replacement, and that the text must not leave the machine.

WHAT THIS IS
JATE is the Java automatic term extraction library, and it now has a
Python rewrite that keeps the formulas of the original and drops the
Solr it used to need.  That is the bridge: the same algorithms, in the
language the pipeline is written in, with no JVM and no build step.  This
script runs JATE's measures over the books and writes their scores, so
that the scorer can use them as features and so that each measure can be
measured on its own against the gold set.

The books are cleaned first, exactly as the candidate generator cleans
them: the page furniture, the citations, the inside of the figures and
the back matter are taken out, because a term is not in them.

    ~/Documents/book2corpus/.venv-term/bin/python scripts/termhood_jate.py \
        --corpus-root <corpus>

What it writes:

    index/admission/jate/<book>.json   the terms and the scores per measure
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import debris
from book2corpus import projection

# the measures the corpus carries, and the ones the scorer was measured
# with.  The library offers chi_square and ncvalue as well; this port does
# not ask for them, because eight measures would change the scorer own
# feature set under a registered instrument.  There is no alias for an old
# name: an unknown measure is an error, not a guess.  The library is
# jate 3.3.0.
ALGORITHMS = ["cvalue", "ridf", "tfidf", "weirdness", "rake", "basic"]


def clean_chapters(corpus, book):
    """The chapters of a book, cleaned the way the generator cleans them."""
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


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--books", default="")
    parser.add_argument("--algorithms", default=",".join(ALGORITHMS))
    parser.add_argument("--min-frequency", type=int, default=1)
    parser.add_argument("--max-words", type=int, default=6)
    args = parser.parse_args(argv)

    from jate.api import compare

    corpus = args.corpus_root
    books = sorted(name for name in os.listdir(corpus)
                   if os.path.isdir(os.path.join(corpus, name, "chapters")))
    if args.books:
        wanted = [b.strip() for b in args.books.split(",") if b.strip()]
        books = [b for b in books if b in wanted]

    out_dir = os.path.join(corpus, "index", "admission", "jate")
    os.makedirs(out_dir, exist_ok=True)
    algorithms = [a.strip() for a in args.algorithms.split(",") if a.strip()]

    for book in books:
        texts = clean_chapters(corpus, book)
        if not texts:
            continue
        try:
            results = compare(texts, algorithms=algorithms,
                              model="en_core_web_sm", extractor="pos_pattern",
                              min_frequency=args.min_frequency,
                              min_words=1, max_words=args.max_words)
        except Exception as exc:
            print("%-26s FAILED: %s" % (book, exc), flush=True)
            continue
        payload = {}
        for name, result in results.items():
            terms = []
            for row in (result.terms if hasattr(result, "terms") else []):
                surface = (getattr(row, "label", None)
                           or getattr(row, "string", None)
                           or getattr(row, "term", None)
                           or getattr(row, "surface_form", None) or "")
                score = getattr(row, "score", 0.0)
                frequency = getattr(row, "frequency", 0)
                terms.append({"term": surface, "score": float(score),
                              "frequency": int(frequency or 0)})
            payload[name] = terms
        with open(os.path.join(out_dir, book + ".json"), "w",
                  encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False)
        sizes = {name: len(terms) for name, terms in payload.items()}
        print("%-26s %s" % (book, sizes), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
