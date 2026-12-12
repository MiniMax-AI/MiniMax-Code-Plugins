"""book2corpus: turn a textbook into a corpus an AI agent can work from.

    python3 -m book2corpus.cli --pages pages.jsonl --leaf-map leaf_page_map.json \
        --out <document> --title "The title" --author "The author" --year 2001

The build has one rule: files are only ever outputs.  Everything a stage
needs is passed to it, so no stage can read back a file an earlier build
left behind and show the wrong title, the wrong counts or an empty
contents list.  The corpus is built in a temporary directory and swapped
into place at the end, so a build that fails leaves the last good corpus
alone.
"""
import argparse
import json
import os
import shutil
import sys

from . import emit, ids, ingest, profile as profile_mod, provenance, qa, verify
from .book import Book

EXIT_GATE = 1
EXIT_TOOL = 2
EXIT_EXPECTATIONS = 3
EXIT_PROFILE = 4

# the files a corpus carries that the build does not produce: the committed
# expectations the build is checked against, and the hand-written citations
CARRIED = ("expectations.json", "probes.json")


def _expectations_summary(gates, counts, profile_summary):
    """What the corpus looks like today: the numbers a change should show."""
    return {
        "counts": counts,
        "profile": profile_summary,
        "gates": {g.name: {"status": g.status, "checked": g.checked,
                           "suspect_count": g.suspect_count}
                  for g in gates},
        "suspects": {row["gate"]: row["count"] for row in verify.collect_suspects(gates)},
    }


def _compare_expectations(path, summary):
    """The committed expectations, and what changed against them.

    A number that moves is either a regression or an improvement, and only
    a person can tell which, so the build proposes and stops.
    """
    if not path or not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        expected = json.load(fh)
    diff = []
    for section in ("counts", "profile"):
        for key, value in (expected.get(section) or {}).items():
            got = (summary.get(section) or {}).get(key)
            if got != value:
                diff.append("%s.%s: expected %s, got %s" % (section, key, value, got))
    for name, wanted in (expected.get("gates") or {}).items():
        got = (summary.get("gates") or {}).get(name)
        if got is None:
            diff.append("gates.%s: not measured any more" % name)
            continue
        for key, value in wanted.items():
            if got.get(key) != value:
                diff.append("gates.%s.%s: expected %s, got %s"
                            % (name, key, value, got.get(key)))
    for name, value in (expected.get("suspects") or {}).items():
        got = (summary.get("suspects") or {}).get(name)
        if got != value:
            diff.append("suspects.%s: expected %s, got %s" % (name, value, got))
    return diff


def main(argv=None):
    # the rules are checked before any work: a rule that quietly stops
    # matching leaves the corpus without its citation scheme, and the
    # conservation gate would still pass
    from . import structure
    structure.self_test()
    from . import selfcheck
    failures = selfcheck.run()
    if failures:
        print("the tool's own checks failed, so no corpus was built:")
        for failure in failures:
            print("  - %s" % failure)
        return EXIT_TOOL

    ap = argparse.ArgumentParser(prog="book2corpus")
    ap.add_argument("--pages", help="pages.jsonl from the scan adapter")
    ap.add_argument("--pdf", help="a born-digital PDF")
    ap.add_argument("--source", choices=["scan", "digital"], default="scan")
    ap.add_argument("--leaf-map", default=None, help="leaf -> printed page map")
    ap.add_argument("--source-pdf", default=None,
                    help="the PDF a scan was made from, hashed into the manifest")
    ap.add_argument("--out", required=True)
    ap.add_argument("--title", default="")
    ap.add_argument("--author", default="")
    ap.add_argument("--year", default="")
    ap.add_argument("--edition", default="")
    ap.add_argument("--isbn", default="")
    ap.add_argument("--source-uri", default="")
    ap.add_argument("--header-band", type=float, default=None,
                    help="the band at the top of the page that holds the running head")
    ap.add_argument("--folio-band", type=float, default=None,
                    help="the band at the foot of the page that holds the folio")
    ap.add_argument("--front-pages", type=int, default=0,
                    help="the leaves of the book that are front matter")
    ap.add_argument("--note-layout", default="end_of_chapter",
                    choices=("end_of_chapter", "foot_of_page"),
                    help="where the book puts its notes")
    ap.add_argument("--paragraph-numbers", default=None,
                    help="the pattern that marks the start of the book's own numbered paragraph")
    ap.add_argument("--extracts-inline", action="store_true",
                    help="the book sets its extracts inside the paragraph they belong to")
    ap.add_argument("--skip-html", action="store_true")
    ap.add_argument("--expect-update", action="store_true",
                    help="write the new expectations as a proposal and stop")
    ap.add_argument("--expect", default=None,
                    help="the committed expectations to check against "
                         "(default: expectations.json in the output directory)")
    args = ap.parse_args(argv)

    if args.source == "digital":
        if not args.pdf:
            ap.error("--source digital needs --pdf")
        bands = {}
        if args.header_band is not None:
            bands["header_band"] = args.header_band
        if args.folio_band is not None:
            bands["folio_band"] = args.folio_band
        pages = ingest.load_digital_pdf(args.pdf, **bands)
        from .digital import DigitalBook
        book = DigitalBook(pages, meta={"title": args.title},
                           extracts_inline=args.extracts_inline,
                           paragraph_numbers=args.paragraph_numbers,
                           note_layout=args.note_layout,
                           front_pages=args.front_pages).run()
        # a book that numbers its own paragraphs has ids of its own;
        # one that does not gets ids anchored to the text
        synthetic = getattr(book, "paragraph_numbering", "unnumbered") != "numbered"
    else:
        if not args.pages:
            ap.error("--source scan needs --pages")
        pages = ingest.load_scan_jsonl(args.pages)
        if args.leaf_map:
            ingest.apply_leaf_page_map(pages, ingest.load_leaf_page_map(args.leaf_map))
        book = Book(pages, meta={"title": args.title})
        book.run()
        synthetic = False

    front_leaf = book.chapters[0].start_leaf if book.chapters else 0
    assigner = ids.IdAssigner(native=not synthetic, front_leaf=front_leaf, synthetic=synthetic)
    assigner.assign(book.paragraphs, book.footnotes)
    if hasattr(book, "link_footnotes"):
        book.link_footnotes()

    # what kind of book this is: what the source declares, and what the book
    # itself says.  The two have to agree, or one of them is wrong.
    declared = {"note_layout": getattr(book, "note_layout", None),
                "paragraph_numbering": getattr(book, "paragraph_numbering", None)}
    book_profile = profile_mod.infer_all(book, declared)
    profile_summary = {key: value["value"] for key, value in book_profile.items()}
    broken = [key for key, value in book_profile.items()
              if key in ("note_layout", "paragraph_numbering")
              and value.get("status") in ("conflict", "unknown")]
    if broken:
        print("the book and its source disagree about %s:" % ", ".join(broken))
        for key in broken:
            print("  %s: %s" % (key, book_profile[key].get("detail", "")))
        return EXIT_PROFILE

    book_meta = {"title": args.title, "authors": [args.author] if args.author else [],
                 "year": args.year, "edition": args.edition, "isbn": args.isbn,
                 "source_uri": args.source_uri}
    counts = {"paragraphs": sum(1 for p in book.paragraphs if p.kind == "body"),
              "headings": sum(1 for p in book.paragraphs if p.kind == "heading"),
              "footnotes": len(book.footnotes), "leaves": len(book.pages),
              "chapters": len(book.chapters)}

    # the gates that need nothing written yet
    gates, failed = qa.run_all(book)

    # everything is built in a temporary directory and swapped into place at
    # the end, so a build that fails leaves the last good corpus alone
    out = args.out.rstrip("/")
    tmp = out + ".tmp"
    if os.path.isdir(tmp):
        shutil.rmtree(tmp)
    os.makedirs(tmp)

    files = []
    p, n = emit.emit_paragraphs(book, tmp)
    files.append({"name": os.path.basename(p), "records": n})
    p, n = emit.emit_footnotes(book, tmp)
    files.append({"name": os.path.basename(p), "records": n})
    cdir, written = emit.emit_chapters(book, tmp)
    for name, count in written:
        files.append({"name": "chapters/" + name, "records": count})
    table_leaves = set()
    for page in book.front_pages:
        if "Table" in (page.header or ""):
            table_leaves.add(page.leaf)
    if table_leaves:
        p, n = emit.emit_tables(book, tmp, table_leaves)
        files.append({"name": os.path.basename(p), "records": n})
    outline = {"chapters": emit.build_outline(book)}
    emit.emit_outline(book, tmp)
    files.append({"name": "outline.json", "records": len(book.chapters)})

    records = emit.paragraph_records(book)
    notes = emit.footnote_map(book)
    if not args.skip_html:
        from . import html as html_mod
        html_text = html_mod.build_html(records, notes, outline, book_meta, counts,
                                        "digital" if synthetic else "scan")
        with open(os.path.join(tmp, "index.html"), "w", encoding="utf-8") as fh:
            fh.write(html_text)
        files.append({"name": "index.html", "records": len(records)})

    # the reader and the chapter files are checked against the corpus they
    # were made from: the reader is read back from the disk, the corpus is
    # the one in memory
    gates, failed = qa.run_all(book, render={
        "html_text": html_text if not args.skip_html else "",
        "records": records, "book_meta": book_meta, "counts": counts,
        "outline": outline, "corpus_dir": tmp})
    suspects = verify.collect_suspects(gates)

    if synthetic:
        known_issues = [
            "The text is the PDF's own text layer, read as the publisher set it: "
            "there is no OCR noise in it, and no reading of the page image was "
            "needed.",
            "This book does not number its paragraphs, so the paragraph ids are "
            "anchored to the text: the unit, the opening words of the paragraph "
            "and a collision counter.  They survive a re-split, and the ordinal "
            "id each one replaced is kept as an alias.",
            "A paragraph is found by its indent, so a paragraph the printer set "
            "flush, or one that opens with a quotation mark, may run into the "
            "paragraph before it.",
            "The notes stand at the end of their chapter and are numbered again "
            "in every chapter, so a note is cited by its chapter and its number.",
            "The reference marks in the prose are the PDF's own superscripts, so "
            "every note is tied to the paragraph that cites it.",
            "Tables and figure captions are kept as their own blocks: they are "
            "not prose, and the paragraph gates do not judge them.",
            "A table is read as its lines, not as its columns: the text layer "
            "gives the row, and where the columns fell is not known. The reader "
            "shows the rows as they were extracted and says so.",
        ]
        id_scheme = {
            "type": "anchored",
            "pattern": "^c\\d{2}-[a-z0-9-]+-\\d+$|^h-\\d{2}-\\d{3}$|^fn-\\d{4}$",
            "native": False,
            "human_citable": True,
            "citation_template": "{authors_short}, {title} ({year}), unit {unit}, para {id}, p {page_start}",
        }
        page_scheme = {"printed_labels": True, "coverage": 1.0,
                       "source": "the book's own printed labels, read from the PDF text layer"}
    else:
        known_issues = [
            "The text comes from a page scan, re-read line by line with Tesseract "
            "at 360 dpi and merged with the PDF's own text layer, so "
            "that no printed line is merged with another and no line is lost.",
            "Words are missing and some are garbled: a few paragraphs end "
            "mid-sentence, and the page images are in the PDF if a better reading "
            "is wanted. Grade C paragraphs are the worst; check the page image "
            "before quoting any of them.",
            "The reference marks inside the prose are OCR garbage - they read as "
            "'*®' or '***' - so a note cannot be tied to the paragraph that "
            "cites it. Every note is placed on the page of its paragraph; the QA "
            "report says how many are exact.",
            "The notes are numbered again in every chapter, and the OCR mangles "
            "some of those numbers, so a note is cited by its chapter and its "
            "number rather than by one sequence for the book.",
            "A few paragraph numbers are missing or used twice, because the OCR "
            "read the same number in two places. The ids stay unique; the book's "
            "own number may not be.",
            "The tables of cases and statutes are the worst-scanned part of the "
            "book: the dot leaders came through as junk and entries run together. "
            "Use the page image for an exact citation.",
            "The mini-table-of-contents that opens each chapter is unreadable in "
            "the OCR and is dropped; the chapter headings are taken from the body "
            "instead.",
        ]
        id_scheme = None
        page_scheme = None

    if synthetic:
        source_meta = {"type": "digital", "format": "pdf",
                       "pages": len(book.pages),
                       "text_origin": "the PDF's own text layer; no OCR was run",
                       "text_layer_sha256": emit.sha256_of_text_layer(book.pages)}
    else:
        source_meta = {"type": "scan", "format": "pdf",
                       "pages_layer_sha256": emit.sha256_of(args.pages) if args.pages else None,
                       "ocr_engine": "tesseract",
                       "ocr_origin": "page images re-read line by line, merged "
                                     "with the PDF's own text layer"}
    source_meta["isbn_check"] = provenance.check_isbn(book.pages, args.isbn)

    summary = _expectations_summary(gates, counts, profile_summary)
    expect_path = args.expect or os.path.join(out, "expectations.json")
    diff = _compare_expectations(expect_path, summary)
    if diff and not args.expect_update:
        proposed = os.path.join(out, "expectations.proposed.json")
        with open(proposed, "w", encoding="utf-8") as fh:
            json.dump(summary, fh, indent=2, ensure_ascii=False)
        print("the corpus no longer matches its committed expectations:")
        for line in diff:
            print("  %s" % line)
        print("proposal written to %s" % proposed)
        shutil.rmtree(tmp, ignore_errors=True)
        return EXIT_EXPECTATIONS

    qp = os.path.join(tmp, "qa_report.json")
    with open(qp, "w", encoding="utf-8") as fh:
        json.dump({"gates": [g.as_dict() for g in gates], "failed": failed,
                   "suspects": suspects,
                   "anomalies": book.anomalies[:200],
                   "spine_gaps": book.spine["gaps"][:200]}, fh, indent=2, ensure_ascii=False)
    files.append({"name": "qa_report.json", "records": len(gates)})

    mp, manifest = emit.build_manifest(book, tmp, gates, files, book_meta, source_meta,
                                  known_issues=known_issues, id_scheme=id_scheme,
                                  page_scheme=page_scheme, profile=book_profile,
                                  environment={"dictionary": qa.dictionary_fingerprint()})
    ip, _n = emit.emit_index_md(book, tmp, gates, manifest, files)
    files.append({"name": "index.md", "records": _n})
    manifest["files"] = emit.with_hashes(tmp, files)
    manifest["expectations"] = summary

    # the corpus carries the files the build does not produce: the committed
    # expectations and the hand-written citations
    for name in CARRIED:
        source = os.path.join(out, name)
        if os.path.exists(source):
            shutil.copy2(source, os.path.join(tmp, name))

    emit.write_manifest(mp, manifest)

    # swap it into place
    old = out + ".old"
    if os.path.isdir(old):
        shutil.rmtree(old)
    if os.path.isdir(out):
        os.rename(out, old)
    os.rename(tmp, out)
    if os.path.isdir(old):
        shutil.rmtree(old)

    print("paragraphs: %d | headings: %d | footnotes: %d"
          % (counts["paragraphs"], counts["headings"], counts["footnotes"]))
    print("profile:", profile_summary)
    print("buckets:", dict(book.line_buckets))
    for g in gates:
        print("  %-26s %-5s %s" % (g.name, g.status, g.value))
    if suspects:
        print("suspects, worst first:")
        for row in suspects:
            print("  %-26s %-5s %d" % (row["gate"], row["status"], row["count"]))
    if failed:
        print("FAILED GATES:", failed)
        return EXIT_GATE
    print("out:", out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
