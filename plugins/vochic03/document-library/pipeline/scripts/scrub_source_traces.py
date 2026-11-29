#!/usr/bin/env python3
"""Take the download's own facts out of a corpus tree.

An earlier version of the pipeline wrote a source line above every
chapter: the name of the file the book was read from, that file's hash,
and the collection the file came from.  Those facts say where a copy came
from, not what the book is, and they do not belong in a study artefact.

This removes them and keeps the bibliographic record instead: the book's
title, its authors, its edition, its ISBN, and the pages the chapter
covers.  Where the corpus repository's README already carries a clean
citation for the book, that citation is used, because a citation a person
wrote is better than one parsed out of a file name.

Only the header lines are touched.  A line of the book's own text that
happens to mention a .pdf - a URL in a reference list - is the book, and
it stays.

    python3 scripts/scrub_source_traces.py <corpus-tree> [--dry-run]

The same scrub can be applied to a single blob of text, which is how a
repository's history is cleaned:

    scrub_bytes(data, citation)
"""
import argparse
import os
import re

COLLECTIONS = ("Anna's Archive", "Anna\u2019s Archive", "Internet Archive",
               "Archive.org", "Z-Library", "Library Genesis", "libgen",
               "libgen.li", "z-lib", "Open Library", "HathiTrust")
FILE_HASH_RE = re.compile(r"\b[0-9a-f]{32}\b")
ARCHIVE_FILE_RE = re.compile(r"\.(pdf|epub|djvu|mobi|azw3|rar|zip)\b", re.I)
ISBN_RE = re.compile(r"isbn1[03]\s*[:=]?\s*([0-9Xx\-]{10,17})", re.I)
README_ROW_RE = re.compile(r"^\|\s*([A-Za-z0-9\-]+)\s*\|\s*(.+?)\s*\|")


def is_header(line):
    """Is this line one of the pipeline's own headers?"""
    return line.startswith("Source:") or line.startswith("# ")


def has_trace(line):
    """Does this header carry a fact about the file rather than the book?"""
    low = line.lower()
    if any(collection.lower() in low for collection in COLLECTIONS):
        return True
    if FILE_HASH_RE.search(line):
        return True
    if ARCHIVE_FILE_RE.search(line):
        return True
    return False


def is_trace(segment):
    text = segment.strip()
    if not text:
        return True
    if FILE_HASH_RE.fullmatch(text):
        return True
    if ARCHIVE_FILE_RE.search(text):
        return True
    for collection in COLLECTIONS:
        if collection.lower() in text.lower():
            return True
    return False


def scrub_source_string(text):
    """The source string, without the file, its hash and its collection."""
    parts = [p.strip() for p in text.split(" -- ")]
    kept = [p for p in parts if p and not is_trace(p)]
    return ", ".join(kept)


def isbn_in(text):
    found = ISBN_RE.search(text)
    return found.group(1) if found else None


def readme_citations(root):
    """The clean citation each corpus has in the repository README."""
    path = os.path.join(root, "README.md")
    if not os.path.exists(path):
        return {}
    out = {}
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            found = README_ROW_RE.match(line)
            if not found:
                continue
            folder, cell = found.group(1), found.group(2)
            if cell and set(cell) - set("- "):
                out[folder] = cell
    return out


def plain(text):
    return text.replace("*", "").strip()


def clean_line(line, citation=None):
    """One header line, with the download's facts taken out of it."""
    if not is_header(line) or not has_trace(line):
        return line, False
    head, sep, tail = line.partition(", PDF pages")
    tail = (sep + tail) if sep else ""
    isbn = isbn_in(head)
    if head.startswith("Source:"):
        body = head[len("Source:"):].strip()
        scrubbed = plain(citation) if citation else scrub_source_string(body)
        if isbn and isbn not in scrubbed:
            scrubbed = "%s. ISBN %s" % (scrubbed.rstrip(". "), isbn)
        return "Source: %s%s" % (scrubbed, tail), True
    scrubbed = citation if citation else scrub_source_string(head[2:].strip())
    return "# %s" % scrubbed, True


def scrub_bytes(data, citation=None):
    """The same scrub, on a blob of text."""
    text = data.decode("utf-8", "replace")
    out = []
    for line in text.splitlines(keepends=True):
        new, _did = clean_line(line, citation)
        out.append(new)
    return "".join(out).encode("utf-8")


# === command line ============================================================

def main(argv=None):
    ap = argparse.ArgumentParser(prog="scrub_source_traces.py")
    ap.add_argument("root", help="the corpus tree to clean")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    citations = readme_citations(args.root)
    changed_files = 0
    changed_lines = 0
    for folder in sorted(os.listdir(args.root)):
        path = os.path.join(args.root, folder)
        if not os.path.isdir(path) or folder.startswith("."):
            continue
        citation = citations.get(folder)
        files = []
        for base, _dirs, names in os.walk(path):
            if ".git" in base:
                continue
            for name in names:
                if name.endswith(".md"):
                    files.append(os.path.join(base, name))
        for file_path in files:
            with open(file_path, encoding="utf-8") as fh:
                lines = fh.readlines()
            out = []
            touched = 0
            for line in lines:
                new, did = clean_line(line, citation)
                if did:
                    touched += 1
                out.append(new)
            if touched:
                changed_files += 1
                changed_lines += touched
                if args.dry_run:
                    print("%s: %d lines" % (os.path.relpath(file_path, args.root), touched))
                    for line in out[:6]:
                        print("    %s" % line.rstrip()[:160])
                else:
                    with open(file_path, "w", encoding="utf-8") as fh:
                        fh.writelines(out)
    print("files: %d | lines: %d | %s" % (changed_files, changed_lines,
                                         "dry run" if args.dry_run else "written"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
