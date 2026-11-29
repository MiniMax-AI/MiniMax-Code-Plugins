"""The HTML reader.

One self-contained file: no network, no build step, just open it.  The reader
is generated from the corpus, so it cannot drift from paragraphs.jsonl.

The reader reads nothing.  Everything it shows is passed in - the records,
the notes, the outline, the book's own metadata and the counts - and it
returns a string.  A stage that read back a file it had not just written
would show the previous build's title and contents, which is exactly the
kind of bug a reader cannot see in itself.

The book is laid out as the book is: the text is grouped by the printed page
it came from, each page carries the running head and the folio, and the
contents sidebar is the book's own hierarchy - chapter, division,
sub-division, paragraph - with the current division opening as you read.

Each block is one element of the kind it is: a paragraph is a paragraph, a
quotation is a quotation, and the lines of a table are shown as the lines
they are, because the text layer does not say where the columns were.
"""
import os
import re
from collections import OrderedDict

from . import index_block

from . import counts_line

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = (open(os.path.join(HERE, "templates", "reader.head.html"), encoding="utf-8").read()
            + open(os.path.join(HERE, "templates", "reader.tail.html"), encoding="utf-8").read())

TABLE_NOTE = ("Columns not recovered from the text layer; the rows are shown "
              "as they were extracted.")


def _esc(text):
    text = "" if text is None else str(text)
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _chapter_titles(outline):
    """Each unit's own name and its title, by number."""
    return {ch["number"]: (ch.get("label") or "", ch["title"])
            for ch in outline.get("chapters", [])}


def _chapter_title(text):
    """The chapter's own name, without the digit the running head carries.

    The running head of this book ends with a stray "1" on some chapters
    ("Causation1", "Damages1"); it is a mark from the scan, not part of
    the name.  A digit that stands on its own is left alone.
    """
    name = (text or "").strip()
    if len(name) > 3 and name[-1] == "1" and name[-2].isalpha():
        name = name[:-1].rstrip()
    return name


def _links(paragraphs):
    out = []
    for para in paragraphs:
        grade = (para.get("grade") or "")
        # the book's own paragraph number when it has one, its own opening
        # words otherwise: a list of internal ids helps nobody
        label = (para.get("marker") or "").strip()
        if not label:
            words = (para.get("text") or "").split()
            label = " ".join(words[:9])
        if not label:
            label = para["id"]
        out.append('<a class="navitem%s" href="#%s" data-page="%s" title="%s">%s</a>'
                   % (" low" if grade == "C" else "", _esc(para["id"]),
                      _esc(para.get("page") or ""),
                      _esc((para.get("text") or "")[:160]), _esc(label)))
    return chr(10).join(out)


def _build_nav(outline):
    """The contents: chapter, division, sub-division, paragraphs."""
    out = []
    for ch in outline.get("chapters", []):
        pages = "%s–%s" % (ch.get("page_start") or "?", ch.get("page_end") or "?")
        out.append('<details class="chapter" open><summary>'
                   '<span class="cnum">%s</span><span class="ctitle">%s</span>'
                   '<span class="pg">%s</span></summary>'
                   % (_esc(ch.get("label") or ch["number"]),
                      _esc(_chapter_title(ch.get("title"))), _esc(pages)))
        if ch.get("paragraphs"):
            out.append('<div class="prose">%s</div>' % _links(ch["paragraphs"]))
        for div in ch.get("divisions", []):
            title = div.get("title") or "Introduction"
            out.append('<details class="division" data-page="%s"><summary>'
                       '<span class="dtitle">%s</span><span class="pg">%s</span></summary>'
                       % (_esc(div.get("page") or ""), _esc(title), _esc(div.get("page") or "")))
            if div.get("paragraphs"):
                out.append('<div class="prose">%s</div>' % _links(div["paragraphs"]))
            for sub in div.get("subsections", []):
                out.append('<details class="subsection" data-page="%s"><summary>'
                           '<span class="stitle">%s</span><span class="pg">%s</span></summary>%s</details>'
                           % (_esc(sub.get("page") or ""), _esc(sub.get("title") or ""),
                              _esc(sub.get("page") or ""),
                              _links(sub.get("paragraphs") or [])))
            out.append("</details>")
        out.append("</details>")
    return "\n".join(out)


def _marks_in(text, notes, pid):
    """The reference marks in the prose, made into links to their notes.

    The characters are not changed: the mark keeps its brackets and is
    wrapped in a sup, so the reader and the corpus still hold the same
    text, character for character.  Returns the marked-up text and the
    ids of the marks that were found - a scan whose reference marks are
    OCR rubbish has none, and its notes then point back to the paragraph.
    """
    marks = {}
    for index, (fid, note) in enumerate(notes, 1):
        marks[str(note.get("n"))] = ("%s-r%d" % (pid, index), fid)
    out = []
    position = 0
    found = []
    for hit in re.finditer(r"\[(\d{1,4})\]", text or ""):
        number = hit.group(1)
        if number not in marks:
            continue
        ref_id, fid = marks[number]
        out.append(_esc(text[position:hit.start()]))
        out.append('<sup class="noteref" id="%s"><a href="#%s" data-note="%s" '
                   'role="doc-noteref">[%s]</a></sup>'
                   % (_esc(ref_id), _esc(fid), _esc(fid), _esc(number)))
        position = hit.end()
        found.append(ref_id)
    out.append(_esc(text[position:]))
    return chr(10).join(out), found


DOT_RUN_RE = re.compile(r"\.{4,}")


def _without_dot_leaders(text):
    """The books' own contents lines, without the dot leaders.

    The leaders are the book's own setting, but a screen cannot draw a
    leader that ends on the margin, so the run of dots is hidden and the
    words around it are left exactly as they are.
    """
    return DOT_RUN_RE.sub(
        lambda m: '<span class="dotrun">' + m.group(0) + '</span>', text)


LAW_TOC_RE = re.compile(r"^(.*?)(\s*\.{4,}\s*)(.*)$")


def _law_toc(text, pid=""):
    """A line of the book own contents: the title, the leaders, the page.

    The book's own contents are apparatus, not text: they are the only
    lines where a run of dots means something.  The dots stay in the
    document, so the text is still exactly the text, and the line is set
    as a column instead of a row of dots.
    """
    found = LAW_TOC_RE.match(text or "")
    if not found:
        return None
    title, dots, page = found.group(1).strip(), found.group(2).strip(), found.group(3).strip()
    if not title:
        return None
    # the book's own run of dots stays in the text: the reader hides it,
    # the words are the book's own
    return ('<p class="tocline" data-para="%s"><span class="toctitle">%s</span>'
            '<span class="dotrun" aria-hidden="true">%s</span>'
            '<span class="tocpage">%s</span></p>'
            % (_esc(pid), _esc(title), _esc(dots), _esc(page)))


def _unit(rec, footnotes):
    """One block: its wrapper, its number, its text, its notes.

    The element that holds the text is chosen by what the block is, so a
    quotation reads as a quotation and a table's lines read as a table's
    lines.  The number stays outside the quotation: it is a locator for
    the unit, not part of the quoted words.
    """
    pid = rec["id"]
    marker = rec.get("native_marker") or pid
    grade = (rec.get("quality") or {}).get("grade", "")
    cls = "para para-unit" + (" low" if grade == "C" else "")
    notes = []
    for fid in rec.get("footnote_ids", []):
        note = footnotes.get(fid)
        if note:
            notes.append((fid, note))
    marked, mark_ids = _marks_in(rec.get("text") or "", notes, pid)
    # the books' own contents lines: the words stay, the dot leaders are
    # hidden, because a screen cannot draw a leader that ends on the margin
    marked = _without_dot_leaders(marked)
    kind = rec.get("block_kind") or "paragraph"
    if kind == "quotation":
        content = '<blockquote class="ptext" data-para="%s">%s</blockquote>' % (
            _esc(pid), marked)
    elif kind == "table":
        content = '<p class="tl" data-para="%s">%s</p>' % (_esc(pid), marked)
    else:
        toc = _law_toc(rec.get("text") or "", pid)
        if toc:
            content = toc
        else:
            content = '<p class="ptext" data-para="%s">%s</p>' % (_esc(pid), marked)
    out = ['<div class="%s" id="%s" data-para-unit="%s" data-notes="%d" data-block="%s">'
           % (cls, _esc(pid), _esc(pid), len(notes), _esc(kind))]
    if rec.get("native_marker"):
        out.append('<a class="pnum" href="#%s" title="Paragraph %s">%s</a>'
                   % (_esc(pid), _esc(marker), _esc(marker)))
    # the ids this paragraph had before: an old citation still lands
    # on the right paragraph
    for alias in rec.get("aliases", []) or []:
        out.append('<a class="alias" id="%s" aria-hidden="true"></a>' % _esc(alias))
    out.append(content)
    if notes:
        out.append('<div class="fnotes">')
        for index, (fid, note) in enumerate(notes, 1):
            ref_id = "%s-r%d" % (pid, index)
            back = ref_id if ref_id in mark_ids else pid
            out.append('<div class="note" id="%s" role="doc-footnote" data-note-of="%s"'
                       ' data-ref="%s" data-note-no="%s">'
                       % (_esc(fid), _esc(pid), _esc(ref_id),
                          _esc(str(note.get("n", "")))))
            # the number links to the mark in the prose when the
            # source has one; a scan whose marks are OCR rubbish
            # has none, and the number links to the paragraph
            out.append('<a class="notenum" href="#%s" role="doc-noteref">%s</a> %s'
                       % (_esc(back), _esc(note.get("n", "")),
                          _esc(note.get("text", ""))))
            out.append('<a class="note-back" href="#%s" data-backlink="%s"'
                       ' aria-label="Back to the reference in paragraph %s">↩ ¶%s</a>'
                       % (_esc(back), _esc(back), _esc(marker), _esc(marker)))
            out.append('</div>')
        out.append('</div>')
    out.append('</div>')
    return chr(10).join(out)


def _build_body(records, footnotes, outline):
    """The text, grouped into the printed pages it came from."""
    titles = _chapter_titles(outline)
    pages = OrderedDict()
    for rec in records:
        key = rec.get("page_start") or ("leaf-%s" % rec.get("leaf_start"))
        pages.setdefault(key, []).append(rec)

    out = []
    for page_key, recs in pages.items():
        folio = "" if page_key.startswith("leaf-") else page_key
        # the folio repeats across the front matter, so the leaf is part of
        # the anchor: two anchors with one id break every link to them
        anchor = "page-%s-%s" % (folio or "leaf", recs[0].get("leaf_start"))
        chapter = recs[0].get("chapter") or 0
        label, title = titles.get(chapter, ("", ""))
        runhead = ("%s &middot; %s" % (_esc(label), _esc(title))) if label else _esc(title)
        out.append('<section class="page" id="%s" data-folio="%s">' % (_esc(anchor), _esc(folio)))
        if runhead:
            out.append('<div class="pagehead"><span class="runhead">%s</span></div>' % runhead)
        out.append('<div class="pagebody">')
        index = 0
        while index < len(recs):
            rec = recs[index]
            if rec.get("kind") == "heading":
                level = "h2" if rec.get("level") == "h2" else "h3"
                out.append('<%s class="sec" id="%s" data-para="%s">%s</%s>'
                           % (level, _esc(rec["id"]), _esc(rec["id"]),
                              _esc(rec["text"]), level))
                index += 1
                continue
            if rec.get("block_kind") == "table":
                # a run of table lines is one table: the text layer gives the
                # lines, not the columns, so the rows are shown as they were
                # extracted and the reader is told that
                run = []
                while (index < len(recs)
                       and recs[index].get("kind") != "heading"
                       and recs[index].get("block_kind") == "table"):
                    run.append(recs[index])
                    index += 1
                out.append('<div class="table-lines" role="group"'
                           ' aria-label="Table (text layer, columns not recovered)">')
                out.append('<p class="tlnote">%s</p>' % _esc(TABLE_NOTE))
                for one in run:
                    out.append(_unit(one, footnotes))
                out.append('</div>')
                continue
            out.append(_unit(rec, footnotes))
            index += 1
        out.append("</div>")
        if folio:
            out.append('<div class="pagefoot"><span class="folio">%s</span></div>' % _esc(folio))
        out.append("</section>")
    return "\n".join(out)


def _orphan_notes(records, footnotes):
    """The notes that belong to no paragraph in this reading.

    They were read from the book, so they are part of it: the reader shows
    them rather than dropping them, and says why they stand on their own.
    """
    owned = set()
    for rec in records:
        for fid in rec.get("footnote_ids", []) or []:
            owned.add(fid)
    return [note for fid, note in sorted(footnotes.items()) if fid not in owned]


def _orphan_section(orphans):
    if not orphans:
        return ""
    out = ['<section class="orphans" id="notes-without-a-paragraph">',
           '<h2>Notes that belong to no paragraph in this reading</h2>',
           '<p class="tlnote">These notes were read from the book, but the '
           'paragraph they belong to was not found. They are kept here rather '
           'than dropped.</p>']
    for note in orphans:
        out.append('<div class="note" id="%s" data-note-no="%s">'
                   '<span class="notenum">%s</span> %s</div>'
                   % (_esc(note.get("id")), _esc(str(note.get("n", ""))),
                      _esc(note.get("n", "")), _esc(note.get("text", ""))))
    out.append('</section>')
    return chr(10).join(out)


def build_html(records, footnotes, outline, book_meta, counts, source_type="scan",
                 index_payload=None):
    """The reader, as a string.

    Nothing is read from disk here: the reader is a function of the corpus
    it was handed, so it cannot show a title, a count or a contents list
    left behind by an earlier build.
    """
    doc = TEMPLATE
    doc = doc.replace("{{TITLE}}", _esc((book_meta or {}).get("title", "")))
    doc = doc.replace("{{SUBTITLE}}", _esc("%s %s" % (
        ", ".join((book_meta or {}).get("authors", []) or []),
        (book_meta or {}).get("year", ""))))
    counts = counts or {}
    doc = doc.replace("{{COUNTS}}", counts_line.to_html(counts_line.law(counts)))
    doc = doc.replace("{{KIND}}", "law")
    doc = doc.replace("{{SEARCH}}", "Search the book (press / )")
    doc = doc.replace("{{JUMP}}", "paragraph 1.1")
    doc = doc.replace("{{CITATION}}", _esc((book_meta or {}).get("citation") or ""))
    if not (book_meta or {}).get("citation"):
        doc = doc.replace('<p class="docmeta-cite"></p>', "")
    doc = doc.replace("{{NAV}}", _build_nav(outline or {"chapters": []}))
    doc = doc.replace("{{BODY}}", _build_body(records, footnotes, outline or {"chapters": []}))
    doc = doc.replace("{{ORPHANS}}", _orphan_section(_orphan_notes(records, footnotes)))
    doc = doc.replace("{{INDEX}}", index_block.render(index_payload))
    if source_type == "digital":
        note = ("This text is the book's own, read from its born-digital PDF: there is no OCR "
                "noise in it.")
        note_more = ("Paragraphs marked as quotations are another author's words. The "
                     "paragraph numbers are the book's own, so a passage can be cited the "
                     "way the book cites it.")
    else:
        note = ("Scan with OCR text: the wording may carry OCR errors.")
        note_more = ("Grade C paragraphs are marked; check the page image before quoting "
                     "them. The paragraph numbers are the book's own, so a passage can be "
                     "cited the way the book cites it.")
    doc = doc.replace("{{NOTE}}", note)
    doc = doc.replace("{{NOTE_MORE}}", "<p>%s</p>" % note_more)
    return doc
