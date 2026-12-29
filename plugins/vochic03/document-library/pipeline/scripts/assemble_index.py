#!/usr/bin/env python3
"""scripts/assemble_index.py - the assemble stage: pure code, no model.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index (briefs 12, 13 and 14).

This stage asks nothing of any model.  It takes the terms the terms stage
admitted and the links the link stage judged, and it works out where those
terms are, which books share them, and what each book's reader should say
about the others.

    python3 scripts/assemble_index.py --corpus-root <corpus>

What it writes:

    index/occurrences/<book>.jsonl   where the terms of one book are
    index/slices/<book>.json         what that book's reader says of others
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import debris, projection, terms  # noqa: E402

ASSEMBLER_VERSION = 3

# the most other books one term may name in the full slice
MAX_BOOKS_PER_TERM = 20

# the most places of one term the reader may link to
MAX_ANCHORS = 5


def _file_hash(path):
    """The hash of a file, or nothing when there is no file."""
    if not os.path.exists(path):
        return ""
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        digest.update(fh.read())
    return digest.hexdigest()


def _body_hash(units):
    """The hash of the text a book's slice was made from."""
    digest = hashlib.sha256()
    for _anchor, _title, body in units:
        digest.update(body.encode("utf-8"))
    return digest.hexdigest()


def read_jsonl(path):
    """A file of objects, one a line."""
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def _title_from_source(text):
    """The book's own name, from the source line its notes carry.

    The line reads "Author, The Book's Title, 5th edition (2025), PDF pages
    1 to 1".  The title is what is between the author and the edition,
    and when the author is the only name before the pages, the title is
    what comes before the year.
    """
    parts = [part.strip() for part in text.split(",")]
    if len(parts) > 1 and not parts[1].lower().startswith("pdf pages"):
        title = ", ".join(parts[1:])
    else:
        title = parts[0]
    title = re.split(r"\s+\d+(st|nd|rd|th) edition|\s*\(\d{4}\)", title)[0]
    title = title.strip().rstrip(",").strip()
    return title if len(title) > 2 else ""


def book_title(corpus, book):
    """The book's own title, as the reader shows it.

    A reader whose title is a folder name names the wrong thing, so the
    title is taken from the book itself: the manifest when there is one,
    and otherwise the source line the notes carry at the top of their
    first chapter.
    """
    manifest = os.path.join(corpus, book, "manifest.json")
    if os.path.exists(manifest):
        with open(manifest, encoding="utf-8") as fh:
            data = json.load(fh)
        found = (data.get("book") or {}).get("title")
        if found:
            return found
    chapters = os.path.join(corpus, book, "chapters")
    if os.path.isdir(chapters):
        for name in sorted(os.listdir(chapters)):
            if not name.endswith(".md"):
                continue
            with open(os.path.join(chapters, name), encoding="utf-8") as fh:
                for line in fh:
                    if line.startswith("Source:"):
                        found = _title_from_source(line.split(":", 1)[1].strip())
                        if found:
                            return found
                        break
            break
    return book


def chapter_title(name, body):
    """The title of a chapter: its own heading, or the name of its file."""
    for head in debris.headings(body):
        if head["level"] == 1 and head["text"]:
            return head["text"]
    stem = re.sub(r"\.md$", "", name)
    stem = re.sub(r"^\d+\s*", "", stem)
    return stem.strip() or name


def chapters_of(book_dir):
    """The chapters of a notes book, in the order the reader shows them."""
    folder = os.path.join(book_dir, "chapters")
    out = []
    for index, name in enumerate(sorted(n for n in os.listdir(folder)
                                       if n.endswith(".md")), 1):
        with open(os.path.join(folder, name), encoding="utf-8") as fh:
            body = fh.read()
        out.append(("ch-%02d" % index, chapter_title(name, body), body))
    return out


def paragraphs_of(book_dir):
    """The paragraphs of a law code, with the ids the reader gives them."""
    path = os.path.join(book_dir, "paragraphs.jsonl")
    out = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            record = json.loads(line)
            if record.get("kind") not in (None, "body"):
                continue
            title = " / ".join(record.get("section_path") or [])
            if not title and record.get("chapter"):
                title = "chapter %s" % record["chapter"]
            out.append((record.get("id") or "", title, record.get("text") or ""))
    return out


def locate(units, rows, furniture=None):
    """Where each term is, in its own book: how often, and where.

    One pass over the words, with the terms in a table, so a book is read
    once and not once per term.  The tokenizer is the one in debris, so
    "occurs" means the same thing here and in the terms stage.
    """
    table = terms.term_table(rows)
    counts = {}
    places = {}
    for anchor, title, body in units:
        # the page furniture and the running heads are not the book's
        # words, so they are not counted
        body = projection.strip_furniture(body, furniture)
        for term_id, _offset, _route in terms.scan_terms(body, table):
            counts[term_id] = counts.get(term_id, 0) + 1
            seen = places.setdefault(term_id, [])
            if len(seen) < MAX_ANCHORS and (anchor, title) not in seen:
                seen.append((anchor, title))
    return counts, places


def main(argv=None):
    ap = argparse.ArgumentParser(prog="assemble_index.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    corpus = args.corpus_root
    index_root = os.path.join(corpus, "index")
    started = time.time()
    books = sorted(d for d in os.listdir(corpus)
                   if not d.startswith(".")
                   and os.path.isdir(os.path.join(corpus, d))
                   and (os.path.isdir(os.path.join(corpus, d, "chapters"))
                        or os.path.exists(os.path.join(corpus, d,
                                                    "paragraphs.jsonl"))))
    titles = {name: book_title(corpus, name) for name in books}

    concepts = read_jsonl(os.path.join(index_root, "concepts.jsonl"))
    member_of = {}
    shared = {}
    for concept in concepts:
        members = concept.get("members") or []
        for member in members:
            member_of[member] = concept["concept_id"]
        names = sorted(set(member.split("|", 1)[0] for member in members))
        for i in range(len(names)):
            for j in range(i + 1, len(names)):
                pair = (names[i], names[j])
                shared[pair] = shared.get(pair, 0) + 1

    found = {}
    for name in books:
        rows = terms.read_terms(os.path.join(index_root, "terms", "%s.jsonl" % name))
        if not rows:
            continue
        book_dir = os.path.join(corpus, name)
        if os.path.exists(os.path.join(book_dir, "paragraphs.jsonl")):
            units = paragraphs_of(book_dir)
        else:
            units = chapters_of(book_dir)
        furniture = projection.furniture_lines("\n".join(body for _a, _t, body in units))
        counts, places = locate(units, rows, furniture)
        found[name] = {"rows": rows, "counts": counts, "places": places}

    written = 0
    for name in sorted(found):
        rows = found[name]["rows"]
        places = found[name]["places"]
        slice_rows = []
        for row in rows:
            canonical = row["canonical"]
            mine = "%s|%s" % (name, canonical)
            concept_id = member_of.get(mine)
            also = []
            if concept_id:
                for other in books:
                    if other == name or other not in found:
                        continue
                    if member_of.get("%s|%s" % (other, canonical)) != concept_id:
                        continue
                    # the other book's own term: the id carries the book
                    seen = found[other]["places"].get(
                        "%s:%s" % (other, canonical), [])
                    anchor, title = seen[0] if seen else ("", "")
                    also.append({"book": other, "title": titles.get(other, other),
                                 "anchor": anchor, "chapter": title,
                                 "count": found[other]["counts"].get(row["term_id"], 0),
                                 "shared": shared.get(tuple(sorted((name, other))), 0),
                                 "concept_id": concept_id})
            also.sort(key=lambda item: (-item["shared"], item["book"]))
            also = also[:MAX_BOOKS_PER_TERM]
            seen = places.get(row["term_id"], [])
            slice_rows.append({
                "term_id": row["term_id"], "label": row["label"],
                "canonical": canonical, "kind": row.get("kind") or "",
                "scope": row.get("scope") or "",
                "count": found[name]["counts"].get(row["term_id"], 0),
                "anchors": [item[0] for item in seen],
                "chapter": seen[0][1] if seen else "",
                "concept_id": concept_id or "",
                "also": also,
            })
        slice_rows.sort(key=lambda row: row["term_id"])
        if not args.dry_run:
            path = os.path.join(index_root, "slices", "%s.json" % name)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as fh:
                json.dump({"book": name, "title": titles.get(name, name),
                           "terms": slice_rows}, fh, indent=1, sort_keys=True,
                          ensure_ascii=False)
                fh.write("\n")
            occurrences = []
            for row in slice_rows:
                occurrences.append({
                    "term_id": row["term_id"], "label": row["label"],
                    "canonical": row["canonical"], "kind": row["kind"],
                    "scope": row["scope"], "count": row["count"],
                    "anchors": row["anchors"], "chapter": row["chapter"],
                    "concept_id": row["concept_id"],
                })
            path = os.path.join(index_root, "occurrences", "%s.jsonl" % name)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as fh:
                for row in occurrences:
                    fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
        written += 1

    # the manifest: one row per book, with the hash of what it holds
    old_manifest = {}
    old_keys = set()
    old_path = os.path.join(index_root, "manifest", "assemble.jsonl")
    for row in read_jsonl(old_path):
        old_manifest[row["unit"]] = row
        old_keys.add(row["key"])
    manifest = []
    for name in sorted(found):
        path = os.path.join(index_root, "slices", "%s.json" % name)
        payload = hashlib.sha256()
        with open(path, "rb") as fh:
            payload.update(fh.read())
        # the key is the hash of what this book was made from, so it
        # changes exactly when the book does
        terms_path = os.path.join(index_root, "terms", "%s.jsonl" % name)
        material = {"book": name, "version": ASSEMBLER_VERSION,
                    "terms": _file_hash(terms_path),
                    "concepts": _file_hash(os.path.join(index_root, "concepts.jsonl")),
                    "text": _body_hash(units)}
        key = hashlib.sha256(
            json.dumps(material, sort_keys=True).encode("utf-8")).hexdigest()
        status = "reused" if key in old_keys else "computed"
        manifest.append({"unit": name, "key": key, "status": status,
                         "output": payload.hexdigest(),
                         "terms": len(found[name]["rows"])})
    if not args.dry_run:
        path = os.path.join(index_root, "manifest", "assemble.jsonl")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            for row in sorted(manifest, key=lambda item: item["unit"]):
                fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
    print("books: %d | concepts: %d | slices: %d | %.1f s"
          % (written, len(concepts), written, time.time() - started))
    return 0


if __name__ == "__main__":
    sys.exit(main())
