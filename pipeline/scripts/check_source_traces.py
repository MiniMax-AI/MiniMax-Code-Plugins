#!/usr/bin/env python3
"""The gate for the traces of the copy: does a corpus name where it came from?

A corpus artefact records the book, not the copy.  The name of the place
the file was downloaded from, the name of that file and the hash of that
file identify a copy, and a corpus that carries them points at where a
copy can be found.  So they are not allowed, and this is the gate that
looks for them: a corpus with a trace in it does not pass.

    python3 scripts/check_source_traces.py <corpus-tree>

WHAT IT READS: every .md, .jsonl, .json and .html file in the tree, and
the search index.  The number of files examined of each type is printed,
because a gate that examined nothing has proved nothing: if a type that
was expected held no file at all, the run fails.

WHAT IT LOOKS FOR: the name of a place a copy is downloaded from, the
digitisation stamp that says who scanned the book, the hash of the file
the book was read from standing on its own, and the name of that file.

The rewriter is the other script: scripts/scrub_source_traces.py takes the
old download headers out.  A manifest that names the copy is not rewritten
blindly - the tool writes that field, so the build writes it again.
"""
import argparse
import collections
import os
import re
import sys

# the places a copy is downloaded from
COLLECTIONS = ("Anna's Archive", "Anna\u2019s Archive", "Internet Archive",
               "Archive.org", "Z-Library", "Library Genesis", "libgen",
               "libgen.li", "z-lib", "Open Library", "HathiTrust")

# a book that mentions a file of its own is the book: the name of a file
# is a trace only where the line says the file was read from somewhere
FILE_NAME_RE = re.compile(
    rb"(?i)(downloaded?|saved|copied|obtained|retrieved|scraped|extracted from|"
    rb"source file|the file|read from)[^\n]{0,80}"
    rb"\.(pdf|epub|djvu|mobi|azw3|rar|zip)\b")

# the hash of the file the book was read from, standing on its own: not
# part of a longer token, and not part of an address
FILE_HASH_RE = re.compile(rb"(?<![0-9A-Za-z/._-])[0-9a-f]{32}(?![0-9A-Za-z/._-])")

# the file types the gate reads
TYPES = (".md", ".jsonl", ".json", ".html")

PATTERNS = (
    ("the name of a place a copy is downloaded from",
     re.compile("|".join(re.escape(name) for name in COLLECTIONS).encode("utf-8"),
                re.IGNORECASE)),
    ("the stamp of the digitisation",
     re.compile(r"digitiz?ed\s+by".encode("utf-8"), re.IGNORECASE)),
    ("the hash of the file the book was read from", FILE_HASH_RE),
    ("the name of the file the book was read from", FILE_NAME_RE),
)


def is_provenance(line):
    """Is this line one of the pipeline own headers?

    A file name or a hash is the trace of a copy only where the pipeline
    wrote it down: a header that says where the book was read from.  A
    reference list that mentions a file of its own is the book own text,
    and it stays.
    """
    body = (line or "").strip()
    return body.startswith("Source:") or body.startswith("# ")


def scan_file(root, path):
    """The traces in one file, read once."""
    with open(path, "rb") as fh:
        blob = fh.read()
    out = []
    for label, pattern in PATTERNS:
        match = pattern.search(blob)
        if not match:
            continue
        start = match.start()
        line_start = blob.rfind(chr(10).encode("ascii"), 0, start) + 1
        line_end = blob.find(chr(10).encode("ascii"), start)
        if line_end < 0:
            line_end = len(blob)
        line = blob[line_start:line_end].decode("utf-8", "replace").strip()[:160]
        if label.startswith("the hash") or label.startswith("the name of the file"):
            if not is_provenance(line):
                # the book own text, not the pipeline own header
                continue
        number = blob.count(chr(10).encode("ascii"), 0, start) + 1
        out.append((os.path.relpath(path, root), number, label, line))
    return out


def scan_tree(root, types=TYPES):
    """Every trace in a tree, and the files examined of each type."""
    findings = []
    counted = collections.Counter()
    for base, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if d != ".git"]
        for name in sorted(names):
            path = os.path.join(base, name)
            suffix = os.path.splitext(name)[1].lower()
            if suffix in types:
                counted[suffix] += 1
                findings.extend(scan_file(root, path))
            elif name.endswith(".sqlite3"):
                counted["search index"] += 1
                findings.extend(scan_file(root, path))
    return findings, counted


def main(argv=None):
    ap = argparse.ArgumentParser(prog="check_source_traces.py")
    ap.add_argument("root", help="the corpus tree to check")
    ap.add_argument("--expect", default=",".join(TYPES),
                    help="the file types that must be there")
    args = ap.parse_args(argv)
    root = os.path.abspath(os.path.expanduser(args.root))
    findings, counted = scan_tree(root)
    expected = [t.strip() for t in args.expect.split(",") if t.strip()]
    missing = [t for t in expected if not counted.get(t)]
    for path, number, what, line in findings:
        print("%s:%s  %s" % (path, number if number else "-", what))
        print("    %s" % line)
    print("examined: %s" % ", ".join("%d %s" % (counted[t], t)
                                   for t in sorted(counted)))
    if missing:
        print("FAILED: no %s file was examined at all" % ", ".join(missing))
        return 1
    if findings:
        print("FAILED: %d traces of the copy" % len(findings))
        return 1
    print("no trace of the copy")
    return 0


if __name__ == "__main__":
    sys.exit(main())