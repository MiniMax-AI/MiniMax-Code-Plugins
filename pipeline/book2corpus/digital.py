"""Structure for a born-digital book.

A digital book gives more than a scan does: real fonts, real indents and a
clean text layer, so the rules are sharper.  The contents page is clean too,
so it supplies the units of the book, their titles and where each begins.
Section headings are the bold display face.  A paragraph is a run of lines
that share an indent, and which indent means "a new paragraph" depends on
whether the unit is prose or a list.  The notes are numbered at the end of
each chapter, and the reference mark in the prose names the note it belongs
to.
"""
import re
from collections import Counter

from . import scrub, structure
from .ir import Chapter, Line, Paragraph

ENDNOTE_RE = re.compile(r"^([0-9]{1,4})\.\s*\t?\s*(.*)$", re.S)
CHAPTER_NO_RE = re.compile(r"^Chapter\s+([0-9]{1,2})$")
HEAD_FONTS = ("Palatino-Bold", "Palatino-BoldItalic",
              "TimesNewRomanPS-Bold", "TimesNewRomanPS-BoldItalic",
              "Times-Bold", "Times-BoldItalic")
# the fonts a display line can be set in: the psychology books are set in
# Palatino, the law books in Times
DISPLAY_FONTS = ("Palatino", "TimesNewRomanPS", "Times")
# how much bigger than the body a display line is.  A book whose body is
# set in a face we do not know gets its threshold from its own body.
DISPLAY_FACTOR = 1.4
# a line of dot leaders is an entry in a list of contents
CONTENTS_RE = re.compile(r"\.{3,}")
TABLE_FONTS = ("Optima", "Optima-Bold", "Optima-Oblique")
DISPLAY_SIZE = 12.0
INDENT_SLACK = 3.0

# what a unit is in the book
PROSE = "prose"        # running prose: the chapters and the preface
FRONT = "front"        # the lists that come before the book
BACK = "back"          # the lists that come after it
APPENDIX = "appendix"  # the appendices

# a unit whose title says it is a list of things rather than prose
LIST_TITLE_RE = re.compile(r"^(list of|index\b|references\b|about the|supplemental)", re.I)
# front matter that is still prose
PROSE_TITLE_RE = re.compile(r"^(preface|foreword|introduction|acknowledg)", re.I)
# a line that is nothing but a list of page numbers
PAGE_LIST_RE = re.compile(r"^[0-9,\u2013\u2014\s]+$")


def _lines_by_leaf(items):
    """The lines of a chapter, gathered by the page they are on."""
    out = {}
    for line, page, margin in items:
        out.setdefault(page.leaf, []).append(line)
    return out


def _display_size(body_size, body_font):
    """The size at which a line is display rather than text.

    The books we know are set in Palatino, and their display type starts
    at twelve points.  A book set in another face gets the threshold from
    its own body, so that its headings are read as headings.
    """
    if body_font and body_font.startswith("Palatino"):
        return DISPLAY_SIZE
    return max(DISPLAY_SIZE, (body_size or 0) * DISPLAY_FACTOR)


def _is_heading(line, display_size=None):
    if not line.font.startswith(HEAD_FONTS):
        return False
    if line.size >= (display_size or DISPLAY_SIZE):
        return False
    return True


def _merge_headings(items):
    """A heading that wraps over two lines is one heading."""
    out = []
    for item in items:
        line, page, margin = item
        if (out and _is_heading(line) and _is_heading(out[-1][0])
                and out[-1][1] is page and abs(out[-1][0].y1 - line.y0) < 40):
            prev = out[-1][0]
            merged = Line(text=prev.text.rstrip() + " " + line.text.strip(),
                          x0=prev.x0, x1=line.x1,
                          y0=prev.y0, y1=line.y1, size=max(prev.size, line.size),
                          font=prev.font, lead=prev.lead or line.lead,
                          sources=prev.sources + line.sources,
                          marks=list(prev.marks) + list(line.marks))
            out[-1] = (merged, page, margin)
            continue
        out.append(item)
    return out


def _mostly_upper(text):
    """Level one headings are set in capitals; level two in ordinary case."""
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return False
    return sum(1 for c in letters if c.isupper()) / len(letters) > 0.8


def _is_display(line, display_size=None):
    if not line.font.startswith(DISPLAY_FONTS):
        return False
    return line.size >= (display_size or DISPLAY_SIZE)


def _left_margin(lines):
    """The text block's left edge.

    The leftmost of the two commonest line starts: a paragraph's first line
    and its continuation lines sit at two different indents, and the block's
    edge is the left of the two.  The minimum over all the lines would be
    wrong, because a centred heading sits further left than the text.
    """
    xs = Counter(round(ln.x0, 1) for ln in lines if ln.x0 > 40)
    if not xs:
        return 0.0
    top = [x for x, _ in xs.most_common(2)]
    return min(top)


def _role_of(label, title, before_first, after_last):
    """What kind of unit this is: prose, a list, or an appendix."""
    if label.startswith("Appendix"):
        return APPENDIX
    if PROSE_TITLE_RE.match(title):
        return PROSE
    if LIST_TITLE_RE.match(title):
        return BACK if not before_first else FRONT
    if before_first:
        return FRONT
    if after_last:
        return BACK
    return PROSE


class DigitalBook:
    """The same surface as Book, built from a born-digital text layer."""

    def __init__(self, pages, meta=None, extracts_inline=False,
                 front_pages=0,
                 note_layout="end_of_chapter",
                 paragraph_numbers=None):
        self.pages = pages
        # a book may set its extracts inside the paragraph they belong to
        self.extracts_inline = extracts_inline
        # a book may print its contents and its tables before the text
        self.front_leaf_count = front_pages
        # a book that numbers its own paragraphs says where they begin
        self.paragraph_numbers = (re.compile(paragraph_numbers)
                                 if paragraph_numbers else None)
        self.meta = meta or {}
        self.chapters = []
        self.paragraphs = []
        self.footnotes = []
        # this book prints its notes at the end of the chapter
        self.note_layout = note_layout
        # and it does not number its paragraphs: it has no citation scheme
        # of its own, so the ids are synthetic
        self.paragraph_numbering = ("numbered" if paragraph_numbers else "unnumbered")
        self.front_pages = []
        self.back_pages = []
        self.input_lines = sum(len(p.lines) for p in pages)
        self.line_buckets = Counter()
        self.anomalies = []
        self.pending_marks = []      # (paragraph, number) resolved once ids exist
        self.spine = {"found": 0, "gaps": [], "expected_by_chapter": {}}

    def run(self):
        self._find_chapters()
        self._assemble()
        self._front_and_back()
        return self

    # -- chapters ----------------------------------------------------------
    def _contents_entries(self):
        """(label, title, page) for every unit the contents page lists.

        A title that wraps over several lines is still one entry: the lines
        are gathered until the line that gives the page number.
        """
        items = []
        pending = []
        for page in self._contents_pages():
            for line in page.lines:
                text = line.text.rstrip("\n").replace("\ufeff", "").strip()
                if not text:
                    continue
                if _is_display(line):
                    continue            # the title of the contents page itself
                page_label = (re.fullmatch(r"[0-9]{1,4}", text)
                              or re.fullmatch(r"[ivxlcdm]{1,7}", text, re.I))
                if page_label and pending:
                    items.append((pending, text))
                    pending = []
                    continue
                if page_label:
                    continue            # the folio of the contents page
                # the number of a chapter entry is set in bold and its title
                # in roman, so the leading face is what says "chapter"
                pending.append((text, line.lead or line.font))
        out = []
        for lines, page in items:
            joined = " ".join(t.replace("\t", " ") for t, _ in lines).strip()
            bold = "Bold" in lines[0][1]
            label, title = "", joined
            m = re.match(r"^([0-9]{1,2})\s+(.*)$", joined)
            if bold and m:
                label, title = "Chapter %s" % m.group(1), m.group(2).strip()
            else:
                m = re.match(r"^(Appendix [A-Z])\s*:?\s*(.*)$", joined)
                if m:
                    label, title = m.group(1), m.group(2).strip()
            out.append((label, title, page))
        return out

    def _contents_pages(self):
        """The pages the contents run over, found from the 'Contents' title.

        The run ends at the next page with a title of its own: the list of
        figures and the list of tables are separate lists, not part of the
        contents.
        """
        index = None
        for i, page in enumerate(self.pages[:40]):
            if page.header.replace("\ufeff", "").strip().lower() == "contents":
                index = i
                break
        if index is None:
            for i, page in enumerate(self.pages[:40]):
                if _display_title(page).lower() == "contents":
                    index = i
                    break
        if index is None:
            return []

        def tabs(page):
            return sum(1 for ln in page.lines if "\t" in ln.text)

        start = index
        while start - 1 >= 0 and tabs(self.pages[start - 1]):
            start -= 1
        end = index
        while end + 1 < len(self.pages):
            nxt = self.pages[end + 1]
            title = _display_title(nxt)
            if title and title.lower() != "contents":
                break            # the list of figures or the list of tables
            head = nxt.header.replace("\ufeff", "").strip().lower()
            if head and head != "contents":
                break
            if tabs(nxt) or not nxt.lines:
                end += 1
                continue
            break
        return self.pages[start:end + 1]

    def _find_chapters(self):
        """The units of the book, taken from the contents page."""
        folio = {}
        for page in self.pages:
            if page.printed_page:
                folio.setdefault(str(page.printed_page).strip().lower(), page.leaf)
        entries = self._contents_entries()
        if not entries:
            return self._chapters_from_display()

        first = last = None
        for i, (label, title, page) in enumerate(entries):
            if label.startswith("Chapter"):
                if first is None:
                    first = i
                last = i
        if first is None:
            first = last = 0

        units = []
        for i, (label, title, page) in enumerate(entries):
            leaf = folio.get(str(page).strip().lower())
            if leaf is None:
                self.anomalies.append({"kind": "contents_page_not_found",
                                       "title": title, "page": page})
                continue
            role = _role_of(label, title, i < first, i > last)
            units.append((leaf, label, title, role))
        units.sort(key=lambda u: u[0])

        for index, (leaf, label, title, role) in enumerate(units):
            end = (units[index + 1][0] - 1 if index + 1 < len(units)
                   else len(self.pages) - 1)
            ch = Chapter(number=index + 1, title=title,
                         start_leaf=leaf, end_leaf=end)
            ch.label = label
            ch.expected_headings = [] if role == PROSE else [role]
            self.chapters.append(ch)

    def _chapters_from_display(self):
        """Fallback: find 'Chapter N' on the page and read the title beside it."""
        starts = []
        for page in self.pages:
            number = None
            title = ""
            for line in page.lines:
                text = line.text.strip().lstrip("\ufeff")
                if number is None and CHAPTER_NO_RE.match(text) and _is_display(line):
                    number = int(CHAPTER_NO_RE.match(text).group(1))
                    continue
                if number is not None and _is_display(line) and not title:
                    title = text
                    break
            if number is not None:
                starts.append((number, title, page.leaf))
        for index, (number, title, leaf) in enumerate(starts):
            end = starts[index + 1][2] - 1 if index + 1 < len(starts) else len(self.pages) - 1
            self.chapters.append(Chapter(number=number, title=title, start_leaf=leaf, end_leaf=end))

    def _chapter_pages(self, ch):
        return [p for p in self.pages if ch.start_leaf <= p.leaf <= ch.end_leaf]

    # -- paragraphs --------------------------------------------------------
    def _assemble(self):
        for ch in self.chapters:
            ch.pages = self._chapter_pages(ch)
            items = []
            for page in ch.pages:
                margin = _left_margin(page.lines)
                for line in page.lines:
                    items.append((line, page, margin))
            self._chapter_text(ch, _merge_headings(items))

    def _chapter_text(self, ch, items):
        roles = set(ch.expected_headings)
        flags = [r for r in ("appendix", "front", "back") if r in roles]
        # a list hangs its entries: the entry itself is flush and its
        # continuation lines are indented.  Prose does the opposite.
        hanging = bool(roles & {"front", "back"})
        # the body's own type size: a block quotation is set smaller
        sizes = Counter(round(l.size, 1) for l, p, m in items
                        if not _is_display(l) and not l.font.startswith(TABLE_FONTS))
        body_size = sizes.most_common(1)[0][0] if sizes else 0
        body_fonts = Counter(l.font for l, p, m in items
                             if not _is_display(l)
                             and not l.font.startswith(TABLE_FONTS))
        body_font = body_fonts.most_common(1)[0][0] if body_fonts else ""
        display_size = _display_size(body_size, body_font)

        # a page may be set in a smaller body than the rest of the
        # chapter - a page of nothing but citations - so the size that
        # tells a quotation from the text is the page's own
        page_sizes = {}
        for leaf, leaf_lines in _lines_by_leaf(items).items():
            counter = Counter(round(l.size, 1) for l in leaf_lines
                              if not _is_display(l)
                              and not l.font.startswith(TABLE_FONTS))
            if counter:
                page_sizes[leaf] = counter.most_common(1)[0][0]
        section = []
        current = None
        prev_indented = None
        in_notes = False
        note = None
        expected = 1

        for line, page, margin in items:
            text = line.text.strip().lstrip("\ufeff")
            marker = None
            if not text:
                continue
            if _is_display(line, display_size):
                self.line_buckets["furniture"] += 1
                continue
            if line.font.startswith(TABLE_FONTS):
                # a table or a figure caption: kept, but not prose.  It does
                # not end the paragraph it stands beside: a figure at the top
                # of a page carries on the paragraph from the page before.
                para = Paragraph(kind="table", text=text, chapter=ch.number)
                para.leaf_start = page.leaf
                para.leaf_end = page.leaf
                para.page_start = page.printed_page
                para.page_end = page.printed_page
                para.flags = list(flags)
                self.paragraphs.append(para)
                ch.paragraphs.append(para)
                self.line_buckets["table"] += 1
                continue

            if in_notes:
                m = ENDNOTE_RE.match(text)
                if m and int(m.group(1)) == expected:
                    note = {"n": int(m.group(1)), "text": m.group(2).strip(),
                            "anchor": "exact", "leaf": page.leaf,
                            "printed": page.printed_page, "chapter": ch.number,
                            "chapter_key": str(ch.number)}
                    self.footnotes.append(note)
                    expected += 1
                    self.line_buckets["footnote"] += 1
                elif note is not None:
                    note["text"] = structure.join_lines([note["text"], text], strict=True)
                    self.line_buckets["footnote"] += 1
                else:
                    self.line_buckets["furniture"] += 1
                continue

            if _is_heading(line, display_size):
                current = None
                if text.strip().upper() == "NOTES" and not (roles & {"front", "back"}):
                    # the notes of this chapter start here
                    in_notes = True
                    expected = 1
                    note = None
                level = "h2" if _mostly_upper(text) else "h3"
                para = Paragraph(kind="heading", text=text, chapter=ch.number,
                                 section_path=list(section))
                para.level = level
                para.path = [text]
                para.leaf_start = page.leaf
                para.leaf_end = page.leaf
                para.page_start = page.printed_page
                para.page_end = page.printed_page
                para.flags = list(flags)
                self.paragraphs.append(para)
                ch.paragraphs.append(para)
                self.line_buckets["heading"] += line.sources
                section = [text]
                continue

            indented = line.x0 > margin + INDENT_SLACK
            page_list = bool(PAGE_LIST_RE.match(text))
            if current is None:
                start = True
            elif hanging:
                # a list: the entry is flush, its continuation lines hang
                start = (not indented) and not page_list
            else:
                # prose: the paragraph's first line is indented, and the
                # lines of a block quotation all are, so a new paragraph
                # also needs the line before it to have been flush
                # a book that sets its extracts inside the paragraph they
                # belong to keeps the paragraph whole: the extract
                # continues it instead of starting a new one
                start = indented and not prev_indented
                marker = None
                if self.paragraph_numbers is not None:
                    found = self.paragraph_numbers.match(text)
                    if found:
                        start = True
                        marker = found.group(1)
                if self.extracts_inline and abs(line.size - page_sizes.get(page.leaf, body_size)) > 0.25:
                    start = False

            if start:
                current = Paragraph(kind="body", chapter=ch.number,
                                    section_path=list(section))
                current.path = list(section)
                current.leaf_start = page.leaf
                current.page_start = page.printed_page
                current.text = text
                current.flags = list(flags)
                if CONTENTS_RE.search(current.text or ""):
                    # a line of dot leaders is an entry in a list of
                    # contents, not prose
                    current.flags = list(flags) + ["contents"]
                if marker:
                    current.native_marker = marker
                page_body = page_sizes.get(page.leaf, body_size)
                if abs(line.size - page_body) > 0.25:
                    current.flags = list(flags) + ["quotation"]
                current.bboxes.append({"leaf": page.leaf, "x0": line.x0, "y0": line.y0,
                                       "x1": line.x1, "y1": line.y1})
                self.paragraphs.append(current)
                ch.paragraphs.append(current)
                self.line_buckets["body"] += 1
            else:
                current.text = structure.join_lines([current.text, text], strict=True)
                current.leaf_end = page.leaf
                current.page_end = page.printed_page
                current.bboxes.append({"leaf": page.leaf, "x0": line.x0, "y0": line.y0,
                                       "x1": line.x1, "y1": line.y1})
                self.line_buckets["body"] += 1
            prev_indented = indented
            for mark in line.marks:
                self.pending_marks.append((current, int(mark)))

    def link_footnotes(self):
        """Tie each reference mark in the prose to the note it numbers.

        The notes come at the end of their chapter, so the marks are still
        waiting when the prose is read, and the paragraphs have no ids until
        they are numbered.  Both are settled here, after the numbering.
        """
        taken = set()
        for para, number in self.pending_marks:
            found = None
            for note in self.footnotes:
                if (note["n"] == number and note["chapter"] == para.chapter
                        and id(note) not in taken):
                    found = note
                    break
            if found is None:
                # the note this mark names is already anchored to another
                # paragraph: the mark points at a note that is not there
                self.anomalies.append({"kind": "mark_without_note",
                                       "number": number, "chapter": para.chapter})
                continue
            found["anchor_id"] = para.id or None
            para.footnote_ids.append(found)
            taken.add(id(found))

    # -- front and back ----------------------------------------------------
    def _front_and_back(self):
        if not self.chapters:
            self.front_pages = list(self.pages)
            return
        first = self.chapters[0].start_leaf
        last = self.chapters[-1].end_leaf
        self.front_pages = [p for p in self.pages if p.leaf < first]
        if self.front_leaf_count:
            self.front_pages = [p for p in self.pages
                             if p.leaf < self.front_leaf_count]
        self.back_pages = [p for p in self.pages if p.leaf > last]
        for page in self.front_pages + self.back_pages:
            stamped = set(id(ln) for ln in scrub.stamp_lines(page.lines))
            for line in page.lines:
                if id(line) in stamped:
                    self.line_buckets["digitisation"] += 1
                    continue
                text = line.text.replace("\ufeff", "").strip()
                if not text:
                    continue
                para = Paragraph(kind="body", text=text, chapter=0,
                                 leaf_start=page.leaf, leaf_end=page.leaf,
                                 page_start=page.printed_page, page_end=page.printed_page)
                self.paragraphs.append(para)
                self.line_buckets["body"] += 1


def _display_title(page):
    """The title a page carries at the top: the display face, set large."""
    for line in page.lines:
        if line.font.startswith("Palatino") and line.size >= 16.0:
            return line.text.strip()
    return ""
