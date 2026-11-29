"""The pipeline: pages in, paragraphs out.

Order matters.  Chapters are found from the page bodies, because the running
head is furniture.  Footnotes are split per page with the chapter's own
footnote number sequence as the constraint, because the OCR interleaves them
with the body text.  Paragraphs are assembled from the marker spine, and the
mini-table-of-contents that opens each chapter is dropped and kept only as a
noisy list of headings to check the detected ones against.

Every input line is counted, so the conservation gate can prove that no text
was lost on the way through.
"""
from collections import Counter

from . import layout, scrub, structure
from .ir import Paragraph


class Book:
    def __init__(self, pages, meta=None):
        self.pages = pages
        self.meta = meta or {}
        self.chapters = []
        self.paragraphs = []
        self.footnotes = []
        # this book prints its notes at the foot of the page
        self.note_layout = "foot_of_page"
        # and it numbers its paragraphs: those numbers are its citation
        # scheme, the way its own index and its tables of cases cite them
        self.paragraph_numbering = "numbered"
        self.note_anchors = []      # (note, paragraph) settled once ids exist
        self.front_pages = []
        self.back_pages = []
        self.input_lines = sum(len(p.lines) for p in pages)
        self.line_buckets = Counter()
        self.anomalies = []
        self.spine = {"found": 0, "gaps": [], "expected_by_chapter": {}}
        self._vocab = None

    # -- stages ------------------------------------------------------------
    def run(self):
        for page in self.pages:
            layout.split_furniture(page)
            self.line_buckets["furniture"] += len(page.header_lines) + len(page.furniture)
        self.chapters = structure.detect_chapters(self.pages)
        titles = self._chapter_titles_from_contents()
        for ch in self.chapters:
            if ch.number in titles:
                ch.title = titles[ch.number]
        self._mark_minitoc()
        self._split_footnotes()
        self.hyphenated, self.joined = structure.build_vocabulary(self.pages)
        for ch in self.chapters:
            self._assemble(ch)
        self._front_and_back()
        return self

    def _chapter_titles_from_contents(self):
        """The book's own contents pages list the chapters and their titles.

        They are clean where the running heads are not, so they win.
        """
        import re as _re
        found = {}
        for page in self.pages[:60]:
            for ln in page.lines:
                m = _re.match(r"^Chapter\s+(\d{1,2})\s+(.{3,90})$", ln.text.strip())
                if m:
                    title = m.group(2).strip().rstrip(".,")
                    title = _re.sub(r"^[(\s]+", "", title)
                    if title and int(m.group(1)) not in found:
                        found[int(m.group(1))] = title
        return found

    def _mark_minitoc(self):
        """The mini-table-of-contents that opens a chapter.

        Its numbers are page references, not footnote numbers, and they poison
        the footnote sequence, so they are marked and kept out of the split.
        """
        self.minitoc_ids = set()
        for ch in self.chapters:
            page = self.pages[ch.start_leaf]
            for ln in page.lines:
                if structure.marker_of(ln):
                    break
                # the chapter's first division heading sits before the first
                # paragraph too, and it is real: keep it
                m = structure.ROMAN_HEAD_RE.match(ln.text.strip())
                if m:
                    letters = [c for c in m.group(2) if c.isalpha()]
                    if letters and sum(1 for c in letters if c.isupper()) / len(letters) > 0.8:
                        ch.expected_headings.append(ln.text)
                        continue
                self.minitoc_ids.add(id(ln))
                ch.expected_headings.append(ln.text)
            ch.minitoc_dropped = len([ln for ln in page.lines if id(ln) in self.minitoc_ids])

    def _split_footnotes(self):
        """Per page, with the chapter's footnote sequence as the constraint.

        Every page is split, front and back matter included, so that no line
        is left behind outside the chapter bodies.
        """
        chapter_of = {}
        for ch in self.chapters:
            for leaf in range(ch.start_leaf, ch.end_leaf + 1):
                chapter_of[leaf] = ch.number
        expected_by_chapter = {}
        for page in self.pages:
            number = chapter_of.get(page.leaf)
            if number is None:
                # front and back matter: no footnote sequence to continue
                layout.split_footnotes(page, expected_next=None,
                                       exclude=self.minitoc_ids)
                self.line_buckets["footnote"] += len(page.footnotes)
                continue
            expected = expected_by_chapter.get(number, 1)
            layout.split_footnotes(page, expected_next=expected,
                                  exclude=self.minitoc_ids)
            self.line_buckets["footnote"] += len(page.footnotes)
            nums = [layout.footnote_number(ln) for ln in page.footnotes]
            nums = [n for n in nums if n is not None]
            if nums:
                expected_by_chapter[number] = max(nums) + 1
            for ln in page.footnotes:
                if layout.PARAGRAPH_MARKER_RE.match(ln.text):
                    # a numbered paragraph inside the notes: the boundary of
                    # this page is wrong, and the paragraphs it swallowed are
                    # missing from the corpus
                    self.anomalies.append({"kind": "paragraph_in_notes",
                                           "chapter": number, "leaf": page.leaf,
                                           "marker": ln.text.strip()[:12]})
                    break

    def _chapter_pages(self, ch):
        return [p for p in self.pages if ch.start_leaf <= p.leaf <= ch.end_leaf]

    def _assemble(self, ch):
        ch.pages = self._chapter_pages(ch)
        ch.title = structure.majority_title(ch.pages, ch.title)
        items = []
        for page in ch.pages:
            for ln in page.body:
                items.append((ln, page))
        if not items:
            return

        # the mini-table-of-contents that opens the chapter is always dropped,
        # whether or not a paragraph marker follows it
        kept = []
        for ln, page in items:
            if id(ln) in self.minitoc_ids:
                self.line_buckets["dropped_minitoc"] += 1
                continue
            kept.append((ln, page))
        items = kept
        ch.expected_headings = [t for t in ch.expected_headings if 2 < len(t) < 120]

        section_path = []
        next_roman = 1
        current = None

        def close_current():
            nonlocal current
            current = None

        for idx, (ln, page) in enumerate(items):
            cand = structure.marker_candidate(ln.text)
            # a marker whose chapter digit is not this chapter's is a
            # cross-reference in the back matter, not the start of a
            # paragraph, and must not become one
            marker = structure.marker_of(ln) if (cand and cand["chapter"] == ch.number) else None
            if marker:
                close_current()
                current = Paragraph(kind="body", chapter=ch.number,
                                    native_marker=marker, section_path=list(section_path))
                current.leaf_start = page.leaf
                current.page_start = page.printed_page
                current.text = structure.strip_marker(ln.text)
                current.path = list(section_path)
                current.bboxes.append({"leaf": page.leaf, "x0": ln.x0, "y0": ln.y0,
                                       "x1": ln.x1, "y1": ln.y1})
                self.paragraphs.append(current)
                ch.paragraphs.append(current)
                self.line_buckets["body"] += 1
                self._spine_check(ch, marker)
                continue

            nxt = items[idx + 1][0] if idx + 1 < len(items) else None
            nxt_is_marker = nxt is not None and structure.marker_of(nxt) is not None
            pitch, right = layout.page_metrics(page)[1], max((x.x1 for x in page.lines), default=page.width)
            nxt_is_heading = False
            if nxt is not None and not nxt_is_marker:
                # the line after the next one may be a paragraph marker, and
                # that is what makes the next line a heading: a heading is
                # often followed by a sub-heading, and the sub-heading by
                # the paragraph it introduces
                nxt2 = items[idx + 2][0] if idx + 2 < len(items) else None
                nxt2_is_marker = (nxt2 is not None
                                  and structure.marker_of(nxt2) is not None)
                nxt_is_heading = bool(nxt2_is_marker and structure.is_heading_slot(
                    nxt, page, pitch, right, True, next_roman, False))
            heading = None
            candidate = structure.division_candidate(ln.text.strip())
            if candidate:
                value, raw, rest = candidate
                # the chapter's own sequence decides: a division may not skip
                # back, and the OCR's own variants are repaired by the sequence
                if value == next_roman or (value == next_roman - 1 and "U" in raw):
                    title = rest if (len(rest) >= 3 and rest[:1].isupper()) else "[title not legible in the scan]"
                    if "\u2019" not in title and "\u2018" not in title:
                        title = title.rstrip("'\u201d\u2019!.").strip()
                    heading = ("h2", "%s. %s" % (structure.canonical_roman(next_roman), title), next_roman)
            if heading is None:
                heading = structure.is_heading_slot(ln, page, pitch, right, nxt_is_marker,
                                                   next_roman, nxt_is_heading)
            if heading:
                kind, text, value = heading
                close_current()
                para = Paragraph(kind="heading", text=text, chapter=ch.number,
                                 section_path=list(section_path))
                para.level = kind
                para.leaf_start = page.leaf
                para.leaf_end = page.leaf
                para.page_start = page.printed_page
                para.page_end = page.printed_page
                para.bboxes.append({"leaf": page.leaf, "x0": ln.x0, "y0": ln.y0,
                                    "x1": ln.x1, "y1": ln.y1})
                self.paragraphs.append(para)
                ch.paragraphs.append(para)
                self.line_buckets["heading"] += 1
                if kind == "h2":
                    section_path = [text]
                    para.path = list(section_path)
                    next_roman = (value or next_roman) + 1
                else:
                    section_path = section_path[:1] + [text]
                    para.path = list(section_path)
                continue

            if current is None:
                # text with no paragraph marker in front of it: keep it as body
                current = Paragraph(kind="body", chapter=ch.number, section_path=list(section_path))
                current.leaf_start = page.leaf
                current.page_start = page.printed_page
                current.text = ln.text
                current.path = list(section_path)
                self.paragraphs.append(current)
                ch.paragraphs.append(current)
                self.line_buckets["body"] += 1
                continue
            current.text = structure.join_lines([current.text, ln.text], self.hyphenated, self.joined)
            self.line_buckets["body"] += 1
            current.leaf_end = page.leaf
            current.page_end = page.printed_page
            current.bboxes.append({"leaf": page.leaf, "x0": ln.x0, "y0": ln.y0,
                                   "x1": ln.x1, "y1": ln.y1})

        self._footnotes_for(ch)

    def _spine_check(self, ch, marker):
        parts = marker.split(".")
        if int(parts[0]) != ch.number:
            self.anomalies.append({"kind": "marker_chapter_mismatch", "chapter": ch.number,
                                    "marker": marker})
            return
        self.spine["found"] += 1
        tail = [int(p) for p in parts[1:]]
        key = "ch%d" % ch.number
        expected = self.spine["expected_by_chapter"].get(key, 0) + 1
        if tail and tail[-1] >= expected:
            self.spine["expected_by_chapter"][key] = tail[-1]
        else:
            self.spine["gaps"].append({"chapter": ch.number, "marker": marker, "expected": expected})

    def _footnotes_for(self, ch):
        """Assign numbers and anchor the notes to paragraphs on their page."""
        page_paras = {}
        for para in ch.paragraphs:
            if para.kind != "body":
                continue
            page_paras.setdefault(para.leaf_start, []).append(para)
        expected = 1
        for page in ch.pages:
            if not page.footnotes:
                continue
            notes = []
            for ln in page.footnotes:
                num = layout.footnote_number(ln)
                if num is None:
                    if notes:
                        notes[-1]["text"] = structure.join_lines([notes[-1]["text"], ln.text])
                    continue
                use = num if abs(num - expected) <= 3 else expected
                notes.append({"n": use, "text": ln.text, "anchor": "exact",
                              "leaf": page.leaf, "printed": page.printed_page,
                              "chapter": ch.number, "chapter_key": str(ch.number)})
                expected = use + 1
            clusters = len(structure.SUPERSCRIPT_RE.findall(" ".join(x.text for x in page.body)))
            paras = page_paras.get(page.leaf, [])
            if clusters and clusters == len(notes) and len(paras) == len(notes):
                for para, note in zip(paras, notes):
                    note["anchor"] = "exact"
                    note["anchor_id"] = None
                    para.footnote_ids.append(note)
                    self.note_anchors.append((note, para))
            else:
                for note in notes:
                    note["anchor"] = "approximate"
                    if paras:
                        paras[-1].footnote_ids.append(note)
                        note["anchor_id"] = None
                        self.note_anchors.append((note, paras[-1]))
                    else:
                        note["anchor_id"] = None
                        self.anomalies.append({"kind": "note_without_paragraph",
                                               "chapter": ch.number, "leaf": page.leaf,
                                               "number": note["n"]})
            self.footnotes.extend(notes)

    def link_footnotes(self):
        """Point every note at the paragraph it belongs to.

        The paragraphs carry no ids until they are numbered, so the anchor
        is settled after the numbering: until then the note knows the
        paragraph but not what the paragraph is called.
        """
        for note, para in self.note_anchors:
            note["anchor_id"] = para.id or None

    def _front_and_back(self):
        """Everything before the first chapter and after the last one."""
        if not self.chapters:
            return
        first = self.chapters[0].start_leaf
        last = self.chapters[-1].end_leaf
        self.front_pages = [p for p in self.pages if p.leaf < first]
        self.back_pages = [p for p in self.pages if p.leaf > last]
        for page in self.front_pages + self.back_pages:
            stamped = set(id(ln) for ln in scrub.stamp_lines(page.body))
            for ln in page.body:
                if id(ln) in stamped:
                    # the stamp of the digitisation, not the book: it goes
                    # in a bucket of its own, so that no line of the source
                    # vanishes and the conservation gate still holds
                    self.line_buckets["digitisation"] += 1
                    continue
                para = Paragraph(kind="body", text=ln.text,
                                 leaf_start=page.leaf, leaf_end=page.leaf,
                                 page_start=page.printed_page, page_end=page.printed_page)
                self.paragraphs.append(para)
                self.line_buckets["body"] += 1
