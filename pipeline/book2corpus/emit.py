"""Artefacts.

The agent contract is paragraphs.jsonl plus manifest.json.  Everything else -
the chapter Markdown, the HTML reader - is derived from it, so the files a
person reads and the files a machine reads cannot drift apart.
"""
import hashlib
import json
import os
import re

SCHEMA_VERSION = "1.0.0"

REFS_RE = re.compile(r"((?:\d{1,2}\.\d{1,3})(?:\s*[-–]\s*\d{1,2}\.\d{1,3})?(?:,\s*\d{1,2}\.\d{1,3})*)\s*$")
JUNK_RUN_RE = re.compile(r"[A-Za-z.,'’*|]{10,}")


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_of_text_layer(pages):
    """A hash of the reading itself: the lines, with their places on the page.

    This pins the text the corpus was built from, so a rebuild can be
    checked against it, without saying anything about the file the reading
    came out of.
    """
    h = hashlib.sha256()
    for page in pages:
        h.update(("%d\t%s\n" % (page.leaf, page.printed_page)).encode("utf-8"))
        for line in page.lines:
            h.update(("%s\t%s\t%s\t%s\t%s\n" % (line.text, line.x0, line.y0,
                                                     line.x1, line.y1)).encode("utf-8"))
    return h.hexdigest()


def _clean_entry(text):
    """Drop the OCR of the dot leaders, which is low-entropy junk."""
    def repl(m):
        run = m.group(0)
        letters = [c for c in run.lower() if c.isalpha()]
        if len(run) >= 10 and len(set(letters)) <= 3:
            return " | "
        return run
    out = JUNK_RUN_RE.sub(repl, text)
    out = re.sub(r"\s*\|\s*", " | ", out)
    return re.sub(r"\s+", " ", out).strip(" |")


def parse_table_line(line):
    """A flattened table line: name and citation, then the paragraph refs."""
    m = REFS_RE.search(line)
    if not m:
        return None
    refs_raw = m.group(1)
    head = line[:m.start()]
    if not head.strip():
        return None
    parts = [p.strip() for p in head.split("|") if p.strip()]
    refs = []
    for r in re.findall(r"\d{1,2}\.\d{1,3}", refs_raw):
        refs.append(r)
    entries = []
    for part in parts:
        part = _clean_entry(part)
        if part:
            entries.append(part)
    if not entries:
        return None
    return entries, refs


def block_kind(para):
    """What kind of thing this record is: prose, a quotation, a table, a heading.

    An agent that reads the corpus needs to know that a block quotation is
    someone else's words and that a table is not a sentence.
    """
    if para.kind == "heading":
        return "heading"
    if para.kind == "table":
        return "table"
    if "quotation" in (para.flags or []):
        return "quotation"
    return "paragraph"


def paragraph_records(book):
    """The corpus itself: one record per paragraph, as a list.

    The reader and the gates are made from this list, so what they show and
    what they check are the same records that are written out.
    """
    records = []
    for i, para in enumerate(book.paragraphs):
        para.seq = i
        rec = {
            "id": para.id,
            "seq": para.seq,
            "kind": para.kind,
            "block_kind": block_kind(para),
            "text": para.text,
            "section_path": para.section_path,
            "native_marker": para.native_marker,
            "chapter": para.chapter,
            "leaf_start": para.leaf_start,
            "leaf_end": para.leaf_end,
            "page_start": para.page_start,
            "page_end": para.page_end,
            "quality": para.quality or {"grade": "B", "flags": []},
            "flags": list(para.flags or []),
            "footnote_ids": [f.get("id") for f in para.footnote_ids if f.get("id")],
        }
        if para.bboxes:
            rec["bboxes"] = para.bboxes[:4]
        if getattr(para, "aliases", None):
            # the id this paragraph had before: a citation made against
            # it still resolves
            rec["aliases"] = list(para.aliases)
        records.append(rec)
    return records


def emit_paragraphs(book, outdir):
    path = os.path.join(outdir, "paragraphs.jsonl")
    records = paragraph_records(book)
    with open(path, "w", encoding="utf-8") as fh:
        for rec in records:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return path, len(records)


def footnote_map(book):
    """The notes by their id, the way the reader wants them."""
    return {note["id"]: note for note in book.footnotes if note.get("id")}


def emit_footnotes(book, outdir):
    path = os.path.join(outdir, "footnotes.jsonl")
    with open(path, "w", encoding="utf-8") as fh:
        for note in book.footnotes:
            rec = dict(note)
            rec.pop("chapter_key", None)
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return path, len(book.footnotes)


def emit_chapters(book, outdir):
    """One Markdown file per chapter, one paragraph per line, each with its id."""
    cdir = os.path.join(outdir, "chapters")
    os.makedirs(cdir, exist_ok=True)
    written = []
    for ch in book.chapters:
        stem = ("%s - %s" % (ch.label, ch.title)) if ch.label else ch.title
        stem = re.sub(r"[^A-Za-z0-9 ]", " ", stem)
        stem = re.sub(r"\s+", " ", stem).strip() or "Untitled"
        name = "%02d %s.md" % (ch.number, stem)
        path = os.path.join(cdir, name)
        heading = ("%s: %s" % (ch.label, ch.title)) if ch.label else ch.title
        lines = ["# %s" % heading, ""]
        pages = [p for p in ch.pages]
        if pages:
            lines.append("Pages %s-%s of the printed book." % (
                pages[0].printed_page or "?", pages[-1].printed_page or "?"))
            lines.append("")
        for para in ch.paragraphs:
            if para.kind == "heading":
                level = "##" if (para.section_path and para.section_path[0] == para.text) else "###"
                lines.append("%s %s" % (level, para.text))
                lines.append("")
                continue
            lines.append("[%s] %s" % (para.id, para.text))
            for note in para.footnote_ids:
                lines.append("[%s] %s" % (note.get("id"), note.get("text", "")))
            lines.append("")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines).rstrip() + "\n")
        written.append((name, len(ch.paragraphs)))

    # the front and back matter belong to the book too: they are in the
    # corpus, so they are in the chapter files as well
    loose = [p for p in book.paragraphs if p.kind == "body" and not (p.chapter or 0)]
    if loose:
        name = "00 Front and back matter.md"
        path = os.path.join(cdir, name)
        lines = ["# Front and back matter", ""]
        for para in loose:
            lines.append("[%s] %s" % (para.id, para.text))
            lines.append("")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines).rstrip() + "\n")
        written.append((name, len(loose)))
    return cdir, written


def emit_tables(book, outdir, table_leaves):
    """The tables of cases and statutes, parsed to entry/citation/refs."""
    path = os.path.join(outdir, "tables.jsonl")
    rows = []
    for page in book.pages:
        if page.leaf not in table_leaves:
            continue
        for ln in page.body:
            parsed = parse_table_line(ln.text)
            if not parsed:
                continue
            entries, refs = parsed
            for entry in entries:
                rows.append({"source": page.header or "Table",
                             "entry": entry,
                             "page": page.printed_page,
                             "leaf": page.leaf,
                             "refs": refs})
    with open(path, "w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    return path, len(rows)


def _snippet(text, limit=120):
    text = " ".join((text or "").split())
    return text if len(text) <= limit else text[:limit - 1].rstrip() + "…"


def _first_page(book, start_leaf, end_leaf):
    for leaf in range(start_leaf, end_leaf + 1):
        if book.pages[leaf].printed_page:
            return book.pages[leaf].printed_page
    return None


def _last_page(book, start_leaf, end_leaf):
    for leaf in range(end_leaf, start_leaf - 1, -1):
        if book.pages[leaf].printed_page:
            return book.pages[leaf].printed_page
    return None


def build_outline(book):
    """The book's shape: chapters, divisions, sub-divisions, paragraphs.

    This is the index an agent reads to find a passage and the sidebar is
    built from, so the two cannot disagree.
    """
    chapters = []
    for ch in book.chapters:
        entry = {"number": ch.number, "label": ch.label, "title": ch.title,
                 "page_start": _first_page(book, ch.start_leaf, ch.end_leaf),
                 "page_end": _last_page(book, ch.start_leaf, ch.end_leaf),
                 "divisions": [], "paragraphs": []}
        division = None
        subsection = None
        for para in ch.paragraphs:
            if para.kind == "heading":
                if getattr(para, "level", "h3") == "h2":
                    division = {"title": para.text, "page": para.page_start,
                                "subsections": [], "paragraphs": []}
                    entry["divisions"].append(division)
                    subsection = None
                else:
                    subsection = {"title": para.text, "page": para.page_start,
                                  "paragraphs": []}
                    if division is None:
                        division = {"title": None, "page": para.page_start,
                                    "subsections": [], "paragraphs": []}
                        entry["divisions"].append(division)
                    division["subsections"].append(subsection)
                continue
            item = {"id": para.id, "page": para.page_start,
                    "grade": (para.quality or {}).get("grade"),
                    "text": (para.text or "")[:160]}
            if subsection is not None:
                subsection["paragraphs"].append(item)
            elif division is not None:
                division["paragraphs"].append(item)
            else:
                entry["paragraphs"].append(item)
        chapters.append(entry)
    return chapters


def emit_outline(book, outdir):
    path = os.path.join(outdir, "outline.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"schema_version": SCHEMA_VERSION, "chapters": build_outline(book)},
                  fh, indent=1, ensure_ascii=False)
    return path


def emit_index_md(book, outdir, gates, manifest, files):
    """The human-readable companion to manifest.json."""
    path = os.path.join(outdir, "index.md")
    meta_book = manifest["book"]
    lines = []
    lines.append("# %s - %s (%s)" % (meta_book.get("title", ""), ", ".join(meta_book.get("authors", [])), meta_book.get("year", "")))
    lines.append("")
    lines.append("A chaptered corpus of the book, built for an AI agent to work from: the commentary as numbered paragraphs, the tables of cases and statutes parsed, and a self-contained HTML reader.")
    lines.append("")
    lines.append("## What is here")
    lines.append("")
    lines.append("| File | What it is |")
    lines.append("| --- | --- |")
    lines.append("| paragraphs.jsonl | The agent contract: one JSON object per paragraph, with its id, section path, pages and text. Start here. |")
    lines.append("| footnotes.jsonl | The notes at the foot of each page, with the paragraph they are anchored to. |")
    lines.append("| tables.jsonl | The table of cases and the table of statutes, parsed into entry, citation and paragraph references. |")
    lines.append("| chapters/ | One Markdown file per chapter, one paragraph per line, each line prefixed with its paragraph number. |")
    lines.append("| index.html | A self-contained reader: contents, search, paragraph jump, light and dark, print styles. |")
    lines.append("| manifest.json | The machine-readable manifest: schema version, id scheme, counts, the QA results and the file list. |")
    lines.append("| qa_report.json | Every QA gate, its value, its threshold and its status. |")
    lines.append("")
    lines.append("## The book")
    lines.append("")
    lines.append("- %d chapters, %d numbered paragraphs, %d headings, %d footnotes." % (manifest["counts"]["chapters"], manifest["counts"]["paragraphs"], manifest["counts"]["headings"], manifest["counts"]["footnotes"]))
    source = (manifest.get("source") or {}).get("type", "scan")
    if source == "digital":
        lines.append("- Source: %d pages of the book's own PDF text layer; no OCR was run." % manifest["counts"]["leaves"])
        lines.append("- Printed page numbers are the book's own folios, read from the PDF text layer.")
        lines.append("- Paragraph ids are anchored to the text: the unit, the paragraph's opening words and a collision counter. They survive a re-split, and the ordinal id each one replaced is kept as an alias.")
    else:
        lines.append("- Source: %d pages of scan, re-read line by line and merged with the PDF's own text layer." % manifest["counts"]["leaves"])
        lines.append("- Printed page numbers come from the scan's own page map, not from the OCR.")
        lines.append("- Paragraph ids are the book's own paragraph numbers, so a passage can be cited the way the book cites it.")
    lines.append("")
    lines.append("## Chapters")
    lines.append("")
    for ch in build_outline(book):
        lines.append("### %d. %s" % (ch["number"],
                                     ("%s: %s" % (ch["label"], ch["title"]))
                                     if ch.get("label") else ch["title"]))
        lines.append("")
        lines.append("Pages %s-%s." % (ch["page_start"] or "?", ch["page_end"] or "?"))
        lines.append("")
        for para in ch["paragraphs"]:
            lines.append("- %s  %s" % (para["id"], _snippet(para["text"])))
        for div in ch["divisions"]:
            if div["title"]:
                lines.append("")
                lines.append("**%s**  (p %s)" % (div["title"], div["page"] or "?"))
            for para in div["paragraphs"]:
                lines.append("- %s  %s" % (para["id"], _snippet(para["text"])))
            for sub in div["subsections"]:
                lines.append("")
                lines.append("  *%s*  (p %s)" % (sub["title"], sub["page"] or "?"))
                for para in sub["paragraphs"]:
                    lines.append("  - %s  %s" % (para["id"], _snippet(para["text"])))
        lines.append("")
    lines.append("")
    lines.append("## Quality gates")
    lines.append("")
    lines.append("| Gate | Status | Detail |")
    lines.append("| --- | --- | --- |")
    for g in gates:
        lines.append("| %s | %s | %s |" % (g.name, g.status, g.detail or str(g.value)[:120]))
    lines.append("")
    lines.append("## Known issues")
    lines.append("")
    for issue in manifest.get("known_issues", []):
        lines.append("- %s" % issue)
    lines.append("")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(chr(10).join(lines))
    return path, len(lines)


def build_manifest(book, outdir, gates, files, book_meta, source_meta, known_issues=None,
                   id_scheme=None, page_scheme=None, profile=None, environment=None):
    path = os.path.join(outdir, "manifest.json")
    counts = {
        "paragraphs": sum(1 for p in book.paragraphs if p.kind == "body"),
        "headings": sum(1 for p in book.paragraphs if p.kind == "heading"),
        "footnotes": len(book.footnotes),
        "leaves": len(book.pages),
        "chapters": len(book.chapters),
    }
    manifest = {
        "schema_version": SCHEMA_VERSION,
        "book": book_meta,
        "source": source_meta,
        "id_scheme": id_scheme or {
            "type": "native",
            "pattern": "^(fm|bm)-p\\d{4}$|^\\d{1,2}\\.\\d{1,3}(\\.\\d{1,3})?$",
            "native": True,
            "human_citable": True,
            "citation_template": "{authors_short}, {title} ({year}), para {native_marker}, p {page_start}",
        },
        "page_scheme": page_scheme or {"printed_labels": True, "coverage": 1.0,
                                       "source": "the scan page map (machine inferred)"},
        "counts": counts,
        "profile": profile or {},
        # the word list the grades were measured against, so that a gate
        # result can be read again and not taken on trust
        "environment": environment or {},
        "chapters": [{"number": c.number, "label": c.label, "title": c.title,
                      "leaf_start": c.start_leaf, "leaf_end": c.end_leaf,
                      "page_start": _first_page(book, c.start_leaf, c.end_leaf),
                      "page_end": _last_page(book, c.start_leaf, c.end_leaf),
                      "paragraphs": len([p for p in c.paragraphs if p.kind == "body"]),
                      "headings": len([p for p in c.paragraphs if p.kind == "heading"])}
                     for c in book.chapters],
        "qa": [g.as_dict() for g in gates],
        "files": files,
        "build": {"tool_version": "0.1.0", "config_sha256": None},
        "known_issues": list(known_issues or []),
    }
    return path, manifest


def with_hashes(outdir, files):
    """The file list with the hash of each file, so a stale manifest beside
    a new corpus is detectable and not merely wrong."""
    out = []
    for entry in files:
        path = os.path.join(outdir, entry["name"])
        row = dict(entry)
        if os.path.exists(path):
            row["bytes"] = os.path.getsize(path)
            row["sha256"] = sha256_of(path)
        out.append(row)
    return out


def write_manifest(path, manifest):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2, ensure_ascii=False)
