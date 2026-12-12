#!/usr/bin/env python3
"""scripts/make_candidates_spacy.py - candidates from a part-of-speech pass.

Written 27 Nov 2026 by MCode, after the ruling of Claude Fable 5.2 on the
first candidate generator to add to this pipeline.

WHAT IT IS
The pipeline has generated its candidate names from capitalisation: a
capitalised run in the text is a candidate.  That cannot see a term the
book writes in lower case - "working memory", "operant conditioning" -
and the books gloss a great many of those.  The method the literature
uses is a part-of-speech pass: take the noun phrases, keep the ones that
look like a term, and rank them.

This is that pass, and nothing more.  Every candidate it produces goes
through the same admission rules as every other candidate, and the
admission rules are the ones the gold set has already measured.

THE PATTERN
    (ADJ|NOUN|PROPN|NUM)+        one or more modifiers and a head noun
A determiner or a pronoun at the front is dropped: "the ventral stream"
is a candidate called "ventral stream".

    python3 scripts/make_candidates_spacy.py --corpus-root <corpus>

What it writes:

    index/candidates_spacy/<book>.jsonl   the terms it adds, with a reason
    index/candidates_spacy/summary.json   the counts, per book
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import admission
from book2corpus import debris
from book2corpus import projection

import re

# The back matter of a book is its own terms and other books' terms, not
# the text of the chapter.  In some books it is a chapter of its own,
# which the file name catches; in others it stands at the end of the
# last chapter, and there it is cut here.  Without this the generator
# reads the book's own index, finds every term in it, and the
# measurement becomes circular.
BACK_MATTER_RE = re.compile(
    r"^#{0,3}\s*(subject index|name index|author index|index continued|"
    r"index|glossary|references|bibliography|works cited|further reading)"
    r"\s*$", re.I)


def cut_back_matter(text):
    'The text up to where the back matter starts.'
    lines = (text or "").split("\n")
    for number, line in enumerate(lines):
        if BACK_MATTER_RE.match(line.strip()):
            return "\n".join(lines[:number])
    return text

# The lines of a figure that are the figure's own words: the labels inside
# the drawing.  They are not the book's words and a term is not in them.
# The caption is the book's, so the caption stays.
FIGURE_NOISE = (
    "TEXT IN FIGURE:",
    "CONTENT, by type:",
    "TYPE:",
    "SOURCE:",
)


def defigure(text):
    """The text with the inside of the figures taken out.

    A figure in these books is written as a block: its type, its caption,
    what is in it, the words drawn inside it and where it came from.  The
    words drawn inside it are the drawing's words - "top right box",
    "\"Input processor\"" - and a noun phrase pass over them finds
    phrases like that and calls them terms.  The caption is the book's
    own and stays.
    """
    out = []
    inside = False
    for line in (text or "").split("\n"):
        stripped = line.strip()
        if not inside:
            if stripped.startswith("TYPE:"):
                inside = True
                continue
            if stripped.startswith("CAPTION:"):
                out.append(stripped[len("CAPTION:"):].strip())
                continue
            if any(stripped.startswith(prefix) for prefix in FIGURE_NOISE):
                continue
            if stripped.startswith("[FIGURE"):
                continue
            out.append(line)
            continue
        # inside a figure: the caption is the book's, the rest is the
        # drawing's own words
        if stripped.startswith("CAPTION:"):
            out.append(stripped[len("CAPTION:"):].strip())
        if stripped.startswith("SOURCE:"):
            inside = False
        continue
    return "\n".join(out)

LAW_BOOKS = ("Law-of-Torts-2013", "McDermott-2001", "Stockard-2020",
             "Kelly-2018")
# the words a candidate may not carry at its front
KEEP = ("ADJ", "NOUN", "PROPN", "NUM")


def chapter_files(corpus_root, book):
    folder = os.path.join(corpus_root, book, "chapters")
    if not os.path.isdir(folder):
        return []
    return [os.path.join(folder, name) for name in sorted(os.listdir(folder))
            if name.lower().endswith(".md")]


def read(path):
    with open(path, encoding="utf-8", errors="replace") as handle:
        return handle.read()


def candidates_from_doc(doc):
    """The noun phrases of one document that look like a term."""
    out = []
    for chunk in doc.noun_chunks:
        tokens = [t for t in chunk]
        if not tokens:
            continue
        # a chunk that holds a piece of punctuation is a chunk whose
        # boundary was wrong: "( e.g. , a button press" and "= = 160" are
        # not phrases of the book.  A hyphen inside a word is part of the
        # word, so "short-term" is untouched.
        if any(not any(ch.isalnum() for ch in t.text) for t in tokens):
            continue
        # the front may not be a determiner or a pronoun
        while tokens and tokens[0].pos_ in ("DET", "PRON", "ADV"):
            tokens = tokens[1:]
        if not tokens:
            continue
        if not any(t.pos_ in KEEP for t in tokens):
            continue
        # a candidate is a run of modifiers and nouns, not a whole sentence
        if any(t.pos_ in ("VERB", "AUX") for t in tokens):
            continue
        text = " ".join(t.text for t in tokens).strip()
        if len(text) < 3 or len(text) > 80:
            continue
        if "\n" in text:
            continue
        out.append(text)
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--jobs", type=int, default=8)
    parser.add_argument("--books", default="")
    parser.add_argument("--limit", type=int, default=0,
                        help="only this many books (a trial run)")
    args = parser.parse_args(argv)

    try:
        import spacy
    except ImportError:
        print("spaCy is not installed. Use the venv that has it:")
        print("  ~/Documents/book2corpus/.venv-term/bin/python "
              "scripts/make_candidates_spacy.py ...")
        return 1

    corpus = args.corpus_root
    nlp = spacy.load("en_core_web_sm")
    nlp.max_length = 2_000_000

    books = sorted(name for name in os.listdir(corpus)
                   if os.path.isdir(os.path.join(corpus, name, "chapters")))
    if args.books:
        wanted = [b.strip() for b in args.books.split(",") if b.strip()]
        books = [b for b in books if b in wanted]
    if args.limit:
        books = books[:args.limit]

    out_dir = os.path.join(corpus, "index", "candidates_spacy")
    os.makedirs(out_dir, exist_ok=True)
    summary = {}
    started = time.time()

    for book in books:
        files = chapter_files(corpus, book)
        if not files:
            continue
        texts = [read(path) for path in files]
        # the back matter is made of other books' terms, not this book's:
        # an index, a bibliography, a references list.  Reading it would
        # make the measurement circular, because the gold set is built
        # from those very pages.
        kept = []
        for path, body in zip(files, texts):
            name = os.path.basename(path)
            if projection.excluded_chapter(name, name):
                continue
            kept.append(defigure(debris.clean(cut_back_matter(body))))
        texts = kept
        if not texts:
            continue
        profile = admission.profile_for(
            book, "law" if book in LAW_BOOKS else "prose")
        book_text = admission.BookText("\n".join(texts))

        # the terms the corpus already has, so the new ones are the new ones
        known = set()
        terms_path = os.path.join(corpus, "index", "terms", book + ".jsonl")
        if os.path.exists(terms_path):
            with open(terms_path, encoding="utf-8") as handle:
                for line in handle:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        row = json.loads(line)
                    except ValueError:
                        continue
                    known.add(admission.fold(row.get("label", "")))

        found = {}
        for doc in nlp.pipe(texts, batch_size=32, n_process=args.jobs):
            for name in candidates_from_doc(doc):
                key = admission.fold(name)
                if key:
                    found[key] = name

        rows = []
        added = 0
        for key in sorted(found):
            name = found[key]
            if key in known:
                continue
            decision = admission.admit(name, profile=profile,
                                       book_text=book_text)
            if decision["verdict"] == admission.ADMIT:
                added += 1
                rows.append({"book": book, "term": name,
                             "source": "spacy_noun_chunk"})
        path = os.path.join(out_dir, book + ".jsonl")
        with open(path, "w", encoding="utf-8") as handle:
            for row in rows:
                handle.write(json.dumps(row, ensure_ascii=False) + "\n")
        summary[book] = {"candidates": len(found), "new_terms": added,
                         "chapters": len(files)}
        print("%-26s candidates=%-7d new terms=%-6d (%.0fs)"
              % (book, len(found), added, time.time() - started), flush=True)

    with open(os.path.join(out_dir, "summary.json"), "w",
              encoding="utf-8") as handle:
        json.dump({"summary": summary,
                   "seconds": round(time.time() - started, 1),
                   "model": "en_core_web_sm",
                   "pattern": "(ADJ|NOUN|PROPN|NUM)+"},
                  handle, indent=1, ensure_ascii=False)
    print("done in %.0fs" % (time.time() - started))
    return 0


if __name__ == "__main__":
    sys.exit(main())
