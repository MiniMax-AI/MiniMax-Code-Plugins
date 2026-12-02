#!/usr/bin/env python3
"""Check the committed readers against the notes they were made from.

The build needs the picture library; this check does not.  It reads the
reader, the notes and the manifest that names the pictures, and asks the
gate the same questions it asks at build time: is this reader still the
notes, are the pictures there, is anything pointing outside the book.

    python3 scripts/check_readers.py --corpus-root <corpus>
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from book2corpus import notes_gate
from book2corpus import stamp

HOSTED_RE = re.compile(r'src="(https?://[^"]+?/figures/)')
ID_RE = re.compile(r'id="([^"]+)"')
HREF_RE = re.compile(r'href="#([^"]+)"')


def check_machine_reader(book_dir, reader_path):
    """A machine corpus's reader, checked against the corpus it was made from.

    A machine corpus keeps its paragraphs in paragraphs.jsonl.  The reader
    must carry every one of them, must not be missing a single paragraph
    from the corpus it claims to show, and must not point at an id it does
    not have.
    """
    problems = []
    records = []
    with open(os.path.join(book_dir, "paragraphs.jsonl"), encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                records.append(json.loads(line))
    with open(reader_path, encoding="utf-8") as fh:
        html = fh.read()
    ids = set(ID_RE.findall(html))
    wanted = {r.get("id") for r in records if r.get("id")}
    missing = wanted - ids
    if missing:
        problems.append("%d paragraphs of the corpus are not in the reader"
                        % len(missing))
    if "{{" in html:
        problems.append("the reader has a placeholder that was never filled in")
    broken = {h for h in HREF_RE.findall(html) if h and h not in ids}
    if broken:
        problems.append("%d links in the reader point at ids that are not there"
                        % len(broken))
    # and the words: the reader must show the corpus paragraph by paragraph,
    # which is the question the machine corpus's own gate asks
    try:
        from book2corpus import verify
        scan = verify._ReaderScan()
        scan.feed(html)
        rendered = {}
        for pid, text in scan.units:
            rendered.setdefault(pid, verify._norm(text))
        differing = 0
        for record in records:
            want = verify._norm(record.get("text"))
            got = rendered.get(record.get("id"))
            if got is None or got != want:
                differing += 1
        if differing:
            problems.append("%d paragraphs of the corpus differ in the reader"
                            % differing)
    except Exception as exc:
        problems.append("the reader could not be read back: %s" % exc)
    return problems


def stamp_difference(found):
    """What changed in the tool between the reader and today."""
    today = set(stamp.tool_state(HERE)["files"])
    then = set(found.get("files") or [])
    added = sorted(today - then)
    gone = sorted(then - today)
    if not added and not gone:
        return ""
    parts = []
    if added:
        parts.append("now covered: " + ", ".join(added[:4]))
    if gone:
        parts.append("no longer covered: " + ", ".join(gone[:4]))
    return " (" + "; ".join(parts) + ")"


def stamp_problems(html, root, book):
    """What the reader's stamp says about it, and what it should say.

    A reader without a stamp cannot be checked, and a reader whose
    stamp is older than the index it shows is a reader of another
    corpus.  Both fail: a stale reader that passes the gate is worse
    than no reader at all.
    """
    found = stamp.read_stamp(html)
    if not found:
        return ["the reader has no build stamp"]
    problems = []
    if found["index"] != stamp.index_hash(root, book):
        problems.append("the reader was built from another index")
    if found["tool"] != stamp.tool_hash(HERE):
        problems.append("the reader was built by another version of the tool"
                        + stamp_difference(found))
    return problems


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--picture-base", default="",
                        help="the host the pictures come from, if not the book")
    args = parser.parse_args(argv)
    root = os.path.abspath(os.path.expanduser(args.corpus_root))

    failed = []
    checked = 0
    for book in sorted(os.listdir(root)):
        book_dir = os.path.join(root, book)
        reader = os.path.join(book_dir, "index.html")
        manifest = os.path.join(book_dir, "figures.json")
        if not os.path.exists(reader) or not os.path.exists(manifest):
            continue
        with open(manifest, encoding="utf-8") as fh:
            data = json.load(fh)
        with open(reader, encoding="utf-8") as fh:
            html = fh.read()
        base = args.picture_base
        if not base:
            found = HOSTED_RE.search(html)
            if found:
                base = found.group(1).rstrip("/")
                base = base[: base.rindex("/")] if "/" in base[len("http"):] else base
        if os.path.exists(os.path.join(book_dir, "paragraphs.jsonl")):
            # a machine corpus: its own reader, its own paragraphs, its own gate
            problems = check_machine_reader(book_dir, reader)
        else:
            built = {"manifest": data.get("figures", []),
                     "figure_map": data.get("figure_map", [])}
            problems = notes_gate.check(book_dir, built, html, picture_base=base or None)
        problems.extend(stamp_problems(html, root, book))
        checked += 1
        if problems:
            failed.append((book, problems))
            print("%-28s FAILED %s" % (book, problems[0]))
        else:
            print("%-28s ok" % book)
    # the readers and the books the corpus knows about are the same books
    terms_dir = os.path.join(root, "index", "terms")
    books = set()
    if os.path.isdir(terms_dir):
        for name in os.listdir(terms_dir):
            if name.endswith(".jsonl"):
                books.add(name[:-6])
    if books and len(books) != checked:
        failed.append(("readers", ["the corpus knows %d books and there"
                                     % len(books)]))
        failed[-1][1].append("are %d readers" % checked)
        print("ALARM: the corpus knows %d books and there are %d readers"
              % (len(books), checked))
    print()
    print("readers checked: %d | failed: %d" % (checked, len(failed)))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
