#!/usr/bin/env python3
"""Render the reader of a machine corpus from the corpus itself.

    python3 scripts/render_machine_reader.py --corpus <book directory>

A machine corpus (a book read from a scan or from a born-digital PDF)
keeps its paragraphs, its outline and its notes in files.  The reader can
be rendered from those files without reading the PDF again, which is what
this does: the reader is a view of the corpus, and the corpus is the
truth.

The notes readers are built by scripts/md_corpus2html.py instead; this
script is for the books whose text carries the book's own numbering.
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import html as html_mod
from book2corpus import index_block
from book2corpus import stamp


def load_jsonl(path):
    out = []
    if not os.path.exists(path):
        return out
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                out.append(json.loads(line))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--corpus", required=True, help="the book directory")
    ap.add_argument("--title", default="")
    ap.add_argument("--author", default="")
    ap.add_argument("--year", default="")
    ap.add_argument("--edition", default="")
    ap.add_argument("--isbn", default="")
    ap.add_argument("--citation", default="")
    ap.add_argument("--source-type", default="scan", choices=("scan", "digital"))
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    root = os.path.abspath(os.path.expanduser(args.corpus))
    records = load_jsonl(os.path.join(root, "paragraphs.jsonl"))
    if not records:
        print("no paragraphs.jsonl in %s: this is not a machine corpus" % root)
        return 2
    footnotes = {note["id"]: note for note in load_jsonl(os.path.join(root, "footnotes.jsonl"))}
    with open(os.path.join(root, "outline.json"), encoding="utf-8") as fh:
        outline = json.load(fh)

    # the contents shows the book's own paragraph numbers, so the outline
    # learns them from the paragraphs
    markers = {rec.get("id"): rec.get("native_marker") for rec in records}
    for chapter in outline.get("chapters", []):
        for group in [chapter] + list(chapter.get("divisions") or []) + \
                list(chapter.get("divisions") or [])[0:0]:
            pass
        groups = [chapter] + list(chapter.get("divisions") or [])
        for division in groups:
            for sub in list(division.get("subsections") or []):
                groups.append(sub)
        for group in groups:
            for para in group.get("paragraphs") or []:
                marker = markers.get(para.get("id"))
                if marker:
                    para["marker"] = marker

    manifest = {}
    manifest_path = os.path.join(root, "manifest.json")
    if os.path.exists(manifest_path):
        with open(manifest_path, encoding="utf-8") as fh:
            manifest = json.load(fh)
    counts = dict(manifest.get("counts") or {})
    counts.setdefault("chapters", len(outline.get("chapters", [])))
    counts.setdefault("paragraphs", sum(1 for r in records if r.get("kind") == "body"))
    counts.setdefault("footnotes", len(footnotes))

    # the book's own manifest carries the metadata; the command line
    # overrides it, so a rebuild says the same thing as the reader it
    # replaces
    info = manifest.get("book") or {}
    meta = {"title": args.title or info.get("title") or "",
            "authors": ([args.author] if args.author
                         else (info.get("authors") or [])),
            "year": args.year or info.get("year") or "",
            "edition": args.edition or info.get("edition") or "",
            "isbn": args.isbn or info.get("isbn") or "",
            "citation": args.citation or info.get("citation") or ""}
    index_payload = None
    slice_path = os.path.join(os.path.dirname(os.path.abspath(root)),
                              "index", "slices", "%s.json"
                              % os.path.basename(root))
    if os.path.exists(slice_path):
        with open(slice_path, encoding="utf-8") as fh:
            payload = json.load(fh)
        index_payload = index_block.build(
            payload.get("terms") or [],
            link_to=lambda other, anchor:
            "../%s/index.html#%s" % (other, anchor))
    text = html_mod.build_html(records, footnotes, outline, meta, counts,
                               args.source_type, index_payload)
    # the stamp says what this reader was built from, so the gate can
    # tell it from one built from an older index
    book = os.path.basename(os.path.abspath(root))
    corpus_root = os.path.dirname(os.path.abspath(root))
    state = stamp.tool_state(HERE)
    text = stamp.stamp_html(text, stamp.index_hash(corpus_root, book),
                             state["hash"], state["files"])
    if args.dry_run:
        print("would write %d bytes" % len(text.encode("utf-8")))
        return 0
    with open(os.path.join(root, "index.html"), "w", encoding="utf-8") as fh:
        fh.write(text)
    if os.path.exists(slice_path):
        with open(slice_path, encoding="utf-8") as source:
            payload = json.load(source)
        with open(os.path.join(root, "%s.index.json"
                              % os.path.basename(root)), "w",
                  encoding="utf-8") as fh:
            json.dump(payload, fh, indent=1, sort_keys=True,
                      ensure_ascii=False)
            fh.write("\n")
    print("%s: %d records, %d chapters, %.1f MB"
          % (os.path.basename(root), len(records), counts["chapters"],
             len(text.encode("utf-8")) / 1e6))
    return 0


if __name__ == "__main__":
    sys.exit(main())
