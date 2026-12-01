#!/usr/bin/env python3
"""scripts/make_index.py - the pairs a judge has to decide, and the evidence.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index (briefs 12, 13 and 14).

The forms are the terms that two or more books share, each with the books
that have it and the sentence the code found it in.  The candidates were
the same canonical form.  Every candidate carries the evidence: the
sentence in each book where the term is used, found here in the actual text
by code.  The judge is asked about two words; the evidence tells it what
those words mean in these two books, and it is the code that found them.

    python3 scripts/make_index.py --corpus-root <corpus>

What it writes:

    index/links/forms.jsonl         the forms: one term and every book with it
    index/links/held-back.jsonl      the names held back, and the rule that held them

It is a build step: it reads the corpus and the admitted terms, and it
writes the candidates and nothing else.  It asks nothing of any model.
"""
import argparse
import bisect
import collections
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import admission  # noqa: E402
from book2corpus import terms  # noqa: E402
from book2corpus.pipeline import Settings  # noqa: E402

# a sentence, with its offset in the text
SENTENCE = re.compile(r"[^.!?]*[.!?]+|[^.!?]+")


# the two windows of a term's evidence: the narrow one the judge reads
# first, and the wide one it asks for when the narrow one shows no sense.
# Both are measured: the wide window is the one the pilot used.
EVIDENCE_NARROW = 300
EVIDENCE_WIDE = 1200


def sentences_with_spans(text):
    """The sentences of the text, with where they begin."""
    out = []
    for match in SENTENCE.finditer(text or ""):
        body = match.group(0).strip()
        if body:
            out.append((match.start(), body))
    return out


def pattern_for(label):
    """The pattern that finds a term in the text, however it is spaced."""
    words = [word for word in re.findall(r"[A-Za-z0-9]+", label or "") if word]
    if not words:
        return None
    body = r"[\s\-]+".join(re.escape(word) for word in words)
    return r"(?<![A-Za-z0-9])" + body + r"(?![A-Za-z0-9])"


def book_text(corpus, book):
    """The text of a book, and where its chapters begin."""
    book_dir = os.path.join(corpus, book)
    paragraphs = os.path.join(book_dir, "paragraphs.jsonl")
    if os.path.exists(paragraphs):
        pieces = []
        with open(paragraphs, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    pieces.append(json.loads(line).get("text") or "")
        return "\n\n".join(pieces), None
    folder = os.path.join(book_dir, "chapters")
    pieces = []
    marks = []
    at = 0
    for name in sorted(os.listdir(folder)):
        if not name.endswith(".md"):
            continue
        with open(os.path.join(folder, name), encoding="utf-8") as fh:
            body = fh.read()
        pieces.append(body)
        marks.append((at, name))
        at += len(body) + 2
    return "\n\n".join(pieces), marks


def evidence(text, rows):
    """Where each term is used in this book: the first sentence that has it.

    One pass over the words of the book with the terms in a table, so a
    book is read once and not once per term.

    Two passages come back for each term: the narrow one, the sentence that
    has the term, cut at EVIDENCE_NARROW, and the wide one, the note around
    the term, EVIDENCE_WIDE either side of it and clipped to the paragraph.
    The judge reads the narrow one first and asks for the wide one only for a
    book that comes back with no sense, so a short passage is a reason to look
    again and not a reason to call a book meaningless.
    """
    found = {}
    wide = {}
    routes = {}
    if not rows:
        return found, wide, routes
    table = terms.term_table(rows)
    spans = sentences_with_spans(text)
    starts = [span[0] for span in spans]
    for term_id, offset, route in terms.scan_terms(text, table):
        if term_id in found:
            continue
        position = bisect.bisect_right(starts, offset) - 1
        if position < 0:
            position = 0
        sentence = spans[position][1] if spans else ""
        found[term_id] = sentence.strip()[:EVIDENCE_NARROW]
        wide[term_id] = wide_passage(text, offset)
        routes[term_id] = route
    for row in rows:
        term_id = row.get("term_id")
        if not term_id or term_id in found:
            continue
        # the names the scan will not have: a name spread over a contents
        # line, a key-terms list, an index entry.  The line is shown, so
        # the judge is shown where the book writes the name.
        line = line_occurrence(text, row.get("label") or "")
        if not line:
            line = line_occurrence(text, row.get("canonical") or "")
        if line:
            found[term_id] = line
            wide[term_id] = line
            routes[term_id] = "line"
    return found, wide, routes


def line_occurrence(text, label):
    """The line a name stands on, when the scan will not have it.

    The scan refuses a name whose words stand apart, or whose gap holds a
    line break, and a name in a contents page or a key-terms list is
    spread over its line.  The rule says such a line gives no sense, so
    the judge leaves the book unplaced; but the line is still shown, so
    that no book entry is left with nothing to read.
    """
    words = [word for word in re.findall(r"[A-Za-z0-9]+", label or "") if word]
    if not words:
        return ""
    body = r"[^A-Za-z0-9]+".join(re.escape(word) for word in words)
    for line in (text or "").split("\n"):
        if re.search(body, line, re.I):
            return line.strip()[:EVIDENCE_NARROW]
    return ""


def wide_passage(text, offset):
    """The note around the term: as wide as the measurement went, and no wider.

    EVIDENCE_WIDE characters either side of the term, clipped to the paragraph
    the term is in, so the passage never runs into the next note.
    """
    text = text or ""
    start = max(0, offset - EVIDENCE_WIDE)
    end = min(len(text), offset + EVIDENCE_WIDE)
    before = text.rfind("\n\n", 0, offset)
    if before >= 0:
        start = max(start, before + 2)
    after = text.find("\n\n", offset)
    if after >= 0:
        end = min(end, after)
    return text[start:end].strip()


def main(argv=None):
    ap = argparse.ArgumentParser(prog="make_index.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--books", default="")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    corpus = args.corpus_root
    index_root = os.path.join(corpus, "index")
    # the links folder is the corpus own: a library that has never been
    # judged has no index/links yet, and the build must make it
    if not os.path.isdir(os.path.join(index_root, "links")):
        os.makedirs(os.path.join(index_root, "links"))
    wanted = [b.strip() for b in args.books.split(",") if b.strip()]
    books = sorted(d for d in os.listdir(corpus)
                   if not d.startswith(".")
                   and os.path.isdir(os.path.join(corpus, d))
                   and (os.path.isdir(os.path.join(corpus, d, "chapters"))
                        or os.path.exists(os.path.join(corpus, d,
                                                    "paragraphs.jsonl")))
                   and (not wanted or d in wanted))
    started = time.time()
    settings = Settings()
    index_settings = settings.get("index") or {}
    law_books = frozenset(index_settings.get("law_books") or ())
    by_canonical = {}
    # what each scope of each book holds, so the name indexes can be found
    scope_labels = collections.defaultdict(list)
    for name in books:
        rows = terms.read_terms(os.path.join(index_root, "terms", "%s.jsonl" % name))
        if not rows:
            continue
        text, _marks = book_text(corpus, name)
        snippets, wide, routes = evidence(text, rows)
        for row in rows:
            scope = row.get("scope") or ""
            scope_labels[(name, scope)].append(row.get("label") or "")
            by_canonical.setdefault(row["canonical"], []).append({
                "book": name,
                "term_id": row["term_id"],
                "label": row["label"],
                "kind": row.get("kind") or "",
                "scope": scope,
                "use": snippets.get(row["term_id"], ""),
                "wide": wide.get(row["term_id"], ""),
                "route": routes.get(row["term_id"], ""),
            })

    # the scopes that are the book's own name index: the entries in them
    # are names, and a name there is a name everywhere else too
    people_scopes = set(key for key, labels in scope_labels.items()
                        if admission.is_people_scope(labels))

    # the forms: one row per canonical form, with every book that has it
    forms = []
    held = []
    rules = collections.Counter()
    for canonical, found in sorted(by_canonical.items()):
        # a form is a term two books share, so the books have to be two
        # books: a book that files the same term twice (a singular and a
        # plural, a hyphen and a space) is still one book, and it is
        # one member of the form
        members = []
        seen_books = set()
        for item in sorted(found, key=lambda item: item["book"]):
            if item["book"] in seen_books:
                continue
            seen_books.add(item["book"])
            members.append(item)
        if len(members) < 2:
            continue
        # a name is not a sense two books can share: it stays in the book
        # index and is held back from the link stage
        rule_id = ""
        for item in members:
            people = (item["book"], item.get("scope") or "") in people_scopes
            is_held, rule = admission.citation_tier(
                item["label"], books=[item["book"]],
                law_books=law_books, people_scope=people)
            if is_held:
                rule_id = rule
                break
        if rule_id:
            rules[rule_id] += 1
            held.append({"canonical": canonical, "rule_id": rule_id,
                         "label": members[0]["label"],
                         "books": [item["book"] for item in members],
                         "scopes": sorted(set(item.get("scope") or ""
                                               for item in members)),
                         "reason": "a name, not a sense two books can share"})
            continue
        forms.append({"canonical": canonical, "books": members,
                      "pairs": len(members) * (len(members) - 1) // 2})
    if not args.dry_run:
        path = os.path.join(index_root, "links", "forms.jsonl")
        with open(path, "w", encoding="utf-8") as fh:
            for row in forms:
                fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
        path = os.path.join(index_root, "links", "held-back.jsonl")
        with open(path, "w", encoding="utf-8") as fh:
            for row in held:
                fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
    print("books: %d | canonical forms: %d | shared forms: %d | held back: %d | %.1f s"
          % (len(books), len(by_canonical), len(forms), len(held),
             time.time() - started))
    for rule in sorted(rules):
        print("  held by %-20s %d" % (rule, rules[rule]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
