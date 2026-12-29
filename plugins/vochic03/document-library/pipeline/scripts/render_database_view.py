#!/usr/bin/env python3
"""scripts/render_database_view.py - the corpus as a browsable database.

The corpus is a repository of text files, and it is also a database.  The
SQLite file is the machine view of it; this is the view a person reads: one
dataset whose items are the concepts, the terms and the books, with
properties on the items, several views over the one dataset, and links
between the items.

The shape is the one the gatekept solutions share, and the one Heptabase
carries: a book table and a concepts table linked to each other, a card for
each item, and a view over the dataset rather than a copy of it.  The tools
themselves are hosted and the corpus is local, offline and private, so the
shape is taken and the tools are not.

It is DERIVED, like the database: it is written from the repository, it is
stamped with what it was built from, and it is not committed.  The
repository stays the source of truth.

    python3 scripts/render_database_view.py --corpus-root <corpus>
"""
import argparse
import html
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

VIEW = "index/database"


def read_jsonl(path):
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                try:
                    rows.append(json.loads(line))
                except ValueError:
                    continue
    return rows


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return default


def commit_of(corpus):
    try:
        out = subprocess.run(["git", "-C", corpus, "rev-parse", "HEAD"],
                             capture_output=True, text=True).stdout.strip()
        return out
    except Exception:
        return ""


def esc(text):
    return html.escape(str(text or ""))


def slug(text):
    out = []
    for ch in str(text or ""):
        if ch.isalnum():
            out.append(ch)
        elif ch in " -_":
            out.append("_")
    return "".join(out) or "x"

STYLE = """
body { font-family: -apple-system, BlinkMacSystemFont, sans-serif;
       margin: 0 auto; max-width: 62rem; padding: 2rem 1.5rem;
       color: #1a1a1a; background: #fdfdfc; line-height: 1.55; }
h1 { font-size: 1.5rem; margin: 0 0 .25rem; }
h2 { font-size: 1.1rem; margin: 2rem 0 .5rem; }
.status { color: #6b6b6b; font-size: .85rem; margin: 0 0 1.5rem; }
nav { margin: 0 0 1.5rem; }
nav a { margin-right: 1rem; }
table { border-collapse: collapse; width: 100%; font-size: .88rem; }
th, td { text-align: left; padding: .35rem .6rem; border-bottom: 1px solid #e5e5e2; }
th { font-weight: 600; color: #555; }
code { background: #f1f1ee; padding: .1rem .3rem; border-radius: 3px; font-size: .85em; }
.provenance { background: #f6f6f3; border-left: 3px solid #ccc; padding: .6rem .9rem;
             font-size: .85rem; }
"""


def page(title, body, note=""):
    out = ["<!DOCTYPE html>", "<html lang=en>", "<head>",
           "<meta charset=utf-8>",
           "<meta name=viewport content=width=device-width,initial-scale=1>",
           "<title>" + esc(title) + "</title>",
           "<style>" + STYLE + "</style>", "</head>", "<body>"]
    out.append("<h1>" + esc(title) + "</h1>")
    if note:
        out.append("<p class=status>" + esc(note) + "</p>")
    out.append(body)
    out.append("</body></html>")
    return chr(10).join(out) + chr(10)


def nav(current):
    items = [("index.html", "the dataset"), ("concepts.html", "concepts"),
              ("terms.html", "terms"), ("books.html", "books"),
              ("inventory.html", "the inventory"), ("runs.html", "the runs")]
    out = ["<nav>"]
    for name, label in items:
        if name == current:
            out.append("<b>" + esc(label) + "</b>")
        else:
            out.append("<a href=" + name + ">" + esc(label) + "</a>")
    out.append("</nav>")
    return chr(10).join(out)


def build(corpus, out_dir):
    concepts = read_jsonl(os.path.join(corpus, "index", "concepts.jsonl"))
    manifest = read_jsonl(os.path.join(corpus, "index", "manifest", "link.jsonl"))
    inventory = read_json(os.path.join(corpus, "index", "manifest",
                                      "inventory.json"), {}) or {}
    run = read_json(os.path.join(corpus, "index", "manifest", "link-run.json"),
                    {}) or {}
    settings = read_json(os.path.join(HERE, "settings", "pipeline.json"), {}) or {}
    rule = (settings.get("index") or {}).get("link_rule") or {}
    books = [row.get("book") for row in inventory.get("books") or []]
    unplaced = 0
    for row in manifest:
        unplaced += len(row.get("unplaced") or [])
    stamp = {"corpus_commit": commit_of(corpus),
             "rule_registered": rule.get("registered"),
             "rule_prompt_hash": rule.get("prompt_hash"),
             "evidence_narrow_window": rule.get("evidence_narrow_window"),
             "evidence_wide_window": rule.get("evidence_wide_window"),
             "concepts": len(concepts),
             "books": len(books),
             "forms": len(manifest),
             "unplaced_books": unplaced}
    note = ("the links are provisional: the rule version of "
            + str(rule.get("registered")) + " and the evidence version "
            + str(rule.get("prompt_hash"))[:12])
    provenance = "<p class=provenance>" + "This view is generated from the repository "
    provenance += "and is not committed. The repository is the source of truth.</p>"

    rows = ["<h2>The dataset</h2>",
            "<table><tr><th>what</th><th>how many</th></tr>"]
    for label, key in (("concepts", "concepts"), ("books", "books"),
                        ("forms", "forms"), ("unplaced books", "unplaced_books")):
        rows.append("<tr><td>" + esc(label) + "</td><td>"
                    + esc(stamp[key]) + "</td></tr>")
    rows.append("</table>")
    rows.append(provenance)
    with open(os.path.join(out_dir, "index.html"), "w", encoding="utf-8") as fh:
        fh.write(page("The corpus as a database", nav("index.html") + chr(10)
                        + chr(10).join(rows), note))

    body = ["<table>", "<tr><th>concept</th><th>books</th></tr>"]
    for row in sorted(concepts, key=lambda r: r.get("concept_id") or ""):
        books_in = sorted(set(m.split("|")[0] for m in row.get("members") or []))
        body.append("<tr><td><a href=concept-" + esc(row.get("concept_id"))
                    + ".html>" + esc(row.get("concept_id")) + "</a></td><td>"
                    + esc(", ".join(books_in)) + "</td></tr>")
    body.append("</table>")
    with open(os.path.join(out_dir, "concepts.html"), "w", encoding="utf-8") as fh:
        fh.write(page("The concepts", nav("concepts.html") + chr(10)
                        + chr(10).join(body), note))

    return stamp, concepts, manifest, inventory, run, books


def concept_pages(corpus, out_dir, concepts, manifest, stamp, note):
    """Every concept is an item, and every item is its own page."""
    unplaced_by_term = {}
    for row in manifest:
        for book in row.get("unplaced") or []:
            unplaced_by_term.setdefault(row.get("unit"), []).append(book)
    written = 0
    for row in concepts:
        members = row.get("members") or []
        books_in = sorted(set(m.split("|")[0] for m in members if "|" in m))
        names = sorted(set(m.split("|")[1] for m in members if "|" in m))
        item = ["<h2>Books</h2>", "<ul>"]
        for book in books_in:
            item.append("<li><a href=book-" + slug(book) + ".html>" + esc(book)
                        + "</a></li>")
        item.append("</ul>")
        item.append("<h2>Terms</h2>")
        item.append("<ul>")
        for name in names:
            left = unplaced_by_term.get(name) or []
            text = esc(name)
            if left:
                text += " (" + esc(len(left)) + " book unplaced)"
            item.append("<li>" + text + "</li>")
        item.append("</ul>")
        item.append("<p class=provenance>" + "The links are provisional, under the rule "
                    + "registered " + str(stamp["rule_registered"]) + " and the evidence "
                    + "version " + str(stamp["rule_prompt_hash"])[:12] + ".</p>")
        name = "concept-" + str(row.get("concept_id")) + ".html"
        with open(os.path.join(out_dir, name), "w", encoding="utf-8") as fh:
            fh.write(page("Concept " + str(row.get("concept_id")),
                            nav("concepts.html") + chr(10) + chr(10).join(item),
                            note))
        written += 1
    return written


def book_pages(corpus, out_dir, inventory, stamp, note):
    """A book is an item too, and it links to the concepts it is in."""
    concepts = read_jsonl(os.path.join(corpus, "index", "concepts.jsonl"))
    by_book = {}
    for row in concepts:
        for member in row.get("members") or []:
            if "|" in member:
                book = member.split("|")[0]
                by_book.setdefault(book, set()).add(row.get("concept_id"))
    written = 0
    for entry in inventory.get("books") or []:
        book = entry.get("book")
        if not book:
            continue
        item = ["<h2>Concepts</h2>", "<ul>"]
        for cid in sorted(by_book.get(book) or []):
            item.append("<li><a href=concept-" + esc(cid) + ".html>" + esc(cid)
                        + "</a></li>")
        item.append("</ul>")
        item.append("<h2>What this book holds</h2>")
        item.append("<ul>")
        for label, key in (("terms", "terms"), ("forms", "forms"),
                            ("concept entries", "concept_entries"),
                            ("figure blocks", "figure_blocks"),
                            ("paragraphs", "paragraphs")):
            item.append("<li>" + esc(label) + ": " + esc(entry.get(key)) + "</li>")
        item.append("</ul>")
        with open(os.path.join(out_dir, "book-" + slug(book) + ".html"), "w",
                  encoding="utf-8") as fh:
            fh.write(page(book, nav("books.html") + chr(10) + chr(10).join(item),
                            note))
        written += 1
    return written


def terms_view(corpus, out_dir, manifest, stamp, note):
    """The terms are a view over the one dataset, not a second dataset."""
    rows = {}
    for row in manifest:
        unit = row.get("unit")
        for book in row.get("books") or []:
            rows.setdefault(unit, []).append(book)
    body = ["<table>", "<tr><th>term</th><th>books</th><th>unplaced</th></tr>"]
    for unit in sorted(rows):
        left = len(row.get("unplaced") or [])
        body.append("<tr><td>" + esc(unit) + "</td><td>"
                    + esc(len(rows[unit])) + "</td><td>" + esc(left) + "</td></tr>")
    body.append("</table>")
    with open(os.path.join(out_dir, "terms.html"), "w", encoding="utf-8") as fh:
        fh.write(page("The terms", nav("terms.html") + chr(10)
                        + chr(10).join(body), note))
    return len(rows)


def books_view(corpus, out_dir, inventory, stamp, note):
    """The books are a view over the one dataset as well."""
    body = ["<table>", "<tr><th>book</th><th>kind</th><th>terms</th><th>forms</th>",
            "<tr><th>concept entries</th><th>figure blocks</th><th>paragraphs</th></tr>"]
    for entry in sorted(inventory.get("books") or [],
                        key=lambda r: r.get("book") or ""):
        link = "<a href=book-" + slug(entry.get("book")) + ".html>"
        link += esc(entry.get("book")) + "</a>"
        body.append("<tr><td>" + link + "</td><td>" + esc(entry.get("kind"))
                    + "</td><td>" + esc(entry.get("terms")) + "</td><td>"
                    + esc(entry.get("forms")) + "</td><td>"
                    + esc(entry.get("concept_entries")) + "</td><td>"
                    + esc(entry.get("figure_blocks")) + "</td><td>"
                    + esc(entry.get("paragraphs")) + "</td></tr>")
    body.append("</table>")
    with open(os.path.join(out_dir, "books.html"), "w", encoding="utf-8") as fh:
        fh.write(page("The books", nav("books.html") + chr(10)
                        + chr(10).join(body), note))


def provenance_pages(out_dir, inventory, run, stamp, note):
    """The inventory and the runs are pages about the data, not items."""
    body = ["<h2>What the corpus holds</h2>",
            "<table><tr><th>what</th><th>how many</th></tr>"]
    for key, value in sorted((inventory.get("totals") or {}).items()):
        body.append("<tr><td>" + esc(key) + "</td><td>" + esc(value) + "</td></tr>")
    body.append("</table>")
    body.append("<h2>The identities that must hold</h2>")
    body.append("<ul>")
    for item in inventory.get("identities") or []:
        holds = "holds" if item.get("holds") else "does not hold"
        body.append("<li>" + esc(item.get("name")) + ": " + esc(item.get("left"))
                    + " is " + esc(item.get("right")) + " (" + holds + ")</li>")
    body.append("</ul>")
    with open(os.path.join(out_dir, "inventory.html"), "w", encoding="utf-8") as fh:
        fh.write(page("The inventory", nav("inventory.html") + chr(10)
                        + chr(10).join(body), note))

    body = ["<h2>The run that judged the links</h2>", "<ul>"]
    judge = run.get("judge") or {}
    money = run.get("money") or {}
    body.append("<li>judge: " + esc(judge.get("model")) + "</li>")
    body.append("<li>questions: " + esc(judge.get("questions")) + "</li>")
    body.append("<li>prompt hash: " + esc(judge.get("prompt_hash")) + "</li>")
    body.append("<li>cost: " + esc(money.get("links_total")) + "</li>")
    body.append("<li>corpus commit: " + esc(stamp.get("corpus_commit")) + "</li>")
    body.append("</ul>")
    with open(os.path.join(out_dir, "runs.html"), "w", encoding="utf-8") as fh:
        fh.write(page("The runs", nav("runs.html") + chr(10)
                        + chr(10).join(body), note))


def main(argv=None):
    ap = argparse.ArgumentParser(prog="render_database_view.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--out", default="")
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    out_dir = args.out or os.path.join(corpus, VIEW)
    if not os.path.isdir(out_dir):
        os.makedirs(out_dir)
    stamp, concepts, manifest, inventory, run, books = build(corpus, out_dir)
    note = ("the links are provisional: the rule version of "
            + str(stamp.get("rule_registered")) + " and the evidence version "
            + str(stamp.get("rule_prompt_hash"))[:12])
    written = concept_pages(corpus, out_dir, concepts, manifest, stamp, note)
    books_written = book_pages(corpus, out_dir, inventory, stamp, note)
    terms = terms_view(corpus, out_dir, manifest, stamp, note)
    provenance_pages(out_dir, inventory, run, stamp, note)
    stamp_path = os.path.join(out_dir, "stamp.json")
    with open(stamp_path, "w", encoding="utf-8") as fh:
        json.dump(stamp, fh, indent=1, ensure_ascii=False, sort_keys=True)
        fh.write(chr(10))
    print("the view is written to", out_dir)
    print("concepts: %d | books: %d | terms: %d" % (written, books_written, terms))
    return 0


if __name__ == "__main__":
    sys.exit(main())
