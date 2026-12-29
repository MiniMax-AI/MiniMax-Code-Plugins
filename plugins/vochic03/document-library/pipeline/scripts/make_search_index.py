#!/usr/bin/env python3
"""scripts/make_search_index.py - the search index, derived from the index.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index.

The index's source of truth is the sorted JSONL in the corpus: it is
diffable, merge-friendly and byte-reproducible.  Searching sixteen
thousand rows of it with a scan is fine for a person and slow for
anything else, so this builds the derived thing that is fast: an SQLite
database with FTS5 over the terms and over the concepts.

It is DERIVED.  It is rebuilt from the JSONL every time, it is not
committed, and nothing depends on it except the search.

    python3 scripts/make_search_index.py --corpus-root <corpus>
    python3 scripts/make_search_index.py --corpus-root <corpus> --query amygdala
"""
import argparse
import json
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

SEARCH_INDEX = "index/search.sqlite3"

SCHEMA = """
DROP TABLE IF EXISTS terms;
DROP TABLE IF EXISTS concepts;
CREATE VIRTUAL TABLE terms USING fts5(
    book UNINDEXED, canonical UNINDEXED, label, scope, chapter,
    tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE concepts USING fts5(
    concept_id UNINDEXED, label, books,
    tokenize='unicode61 remove_diacritics 2');
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
"""


def read_jsonl(path):
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def build(corpus, path):
    """The database, built from the JSONL."""
    directory = os.path.dirname(path)
    if directory:
        os.makedirs(directory, exist_ok=True)
    if os.path.exists(path):
        os.remove(path)
    con = sqlite3.connect(path)
    con.executescript(SCHEMA)
    terms = 0
    for name in sorted(os.listdir(os.path.join(corpus, "index", "occurrences"))):
        if not name.endswith(".jsonl"):
            continue
        book = name[:-len(".jsonl")]
        for row in read_jsonl(os.path.join(corpus, "index", "occurrences", name)):
            con.execute("INSERT INTO terms VALUES (?,?,?,?,?)",
                        (book, row.get("canonical") or "", row.get("label") or "",
                         row.get("scope") or "", row.get("chapter") or ""))
            terms += 1
    concepts = 0
    for row in read_jsonl(os.path.join(corpus, "index", "concepts.jsonl")):
        members = row.get("members") or []
        books = []
        for member in members:
            book, _sep, canonical = member.partition("|")
            books.append("%s: %s" % (book, canonical))
        label = ""
        for member in members:
            book, _sep, canonical = member.partition("|")
            path2 = os.path.join(corpus, "index", "occurrences",
                                  "%s.jsonl" % book)
            for found in read_jsonl(path2):
                if found.get("canonical") == canonical:
                    label = found.get("label") or canonical
                    break
            if label:
                break
        con.execute("INSERT INTO concepts VALUES (?,?,?)",
                    (row.get("concept_id") or "", label, "; ".join(books)))
        concepts += 1
    con.execute("INSERT INTO meta VALUES ('terms', ?)", (str(terms),))
    con.execute("INSERT INTO meta VALUES ('concepts', ?)", (str(concepts),))
    con.commit()
    con.close()
    return terms, concepts


def search(path, query, limit=25):
    """What the index holds for a word."""
    if not os.path.exists(path):
        return None
    con = sqlite3.connect(path)
    hits = []
    try:
        for row in con.execute(
                "SELECT book, label, chapter FROM terms WHERE terms MATCH ? "
                "ORDER BY rank LIMIT ?", (query, limit)):
            hits.append(("term",) + row)
        for row in con.execute(
                "SELECT concept_id, label, books FROM concepts "
                "WHERE concepts MATCH ? ORDER BY rank LIMIT ?", (query, limit)):
            hits.append(("concept",) + row)
    except sqlite3.OperationalError as exc:
        print("the query is not one FTS5 understands: %s" % exc)
    con.close()
    return hits


def main(argv=None):
    ap = argparse.ArgumentParser(prog="make_search_index.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--query", default="")
    ap.add_argument("--path", default="")
    args = ap.parse_args(argv)
    path = args.path or os.path.join(args.corpus_root, SEARCH_INDEX)
    if args.query:
        hits = search(path, args.query)
        if hits is None:
            print("no search index yet: run without --query first")
            return 1
        if not hits:
            print("nothing for %r" % args.query)
            return 0
        for kind, first, second, third in hits:
            if kind == "term":
                print("term   %-24s %-40s %s" % (first, second[:40], third))
            else:
                print("concept %-24s %-40s %s" % (first[:24], second[:40],
                                                   third[:60]))
        return 0
    terms, concepts = build(args.corpus_root, path)
    print("search index: %d terms, %d concepts | %s"
          % (terms, concepts, path))
    return 0


if __name__ == "__main__":
    sys.exit(main())
