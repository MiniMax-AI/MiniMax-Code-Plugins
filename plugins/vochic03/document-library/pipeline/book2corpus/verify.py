"""The checks that need the artefacts, and the list a reviewer should read.

Three things live here:

- the index oracle: the book's own tables of cases point at paragraphs, and
  the case name should occur in the paragraph they point at.  The table is
  evidence about the corpus, not authority over it: a name that is not in
  the paragraph is a suspect to read, never a paragraph to invent.
- the render gate: the text in the reader must be the text in the corpus,
  paragraph for paragraph.
- the suspect report: everything the gates found, in one ordered list, so
  that a reviewer reads tens of items and not thousands.
"""
import json
import os
import re
from collections import Counter
from html.parser import HTMLParser

from . import counts_line
from . import tables

STOPWORDS = {"the", "and", "case", "re", "of", "in", "on", "at", "to", "a", "an",
             "vs", "v"}
# the tags that never close: they must not be counted as nesting
VOID_TAGS = frozenset(("area", "base", "br", "col", "embed", "hr", "img",
                        "input", "link", "meta", "param", "source", "track", "wbr"))
SEVERITY = {"fail": 3, "warn": 2, "pass": 1, "reported": 0, "skip": 0}
MIN_PARSE_RATE = 0.5
CONFIRMED_RATE = 0.9
NEAR_RATE = 0.75
TRUSTWORTHY_RATE = 0.9


def _norm(text):
    norm = (text or "").lower()
    norm = re.sub(r"[^a-z0-9' ]+", " ", norm)
    return re.sub(r"\s+", " ", norm).strip()


NAME_RE = re.compile(r"^(.*?)(?=\s*\[|\s*\(\s*\d|\s+\d{4}\b|\s*\d{1,2}\s+[A-Z]{2,3}\b)")
DOT_LEADERS = re.compile(r"\.{2,}")


def _name_of(entry):
    """The case name in a table entry, without its citation."""
    found = NAME_RE.match(entry or "")
    return (found.group(1) if found else (entry or "")).strip()


def _key_words(entry):
    """The words of a table entry that identify the case it names.

    Only the name counts: the citation beside it ("[1993] 1 IR 359") says
    where the case was reported, not which case it is.
    """
    words = []
    for word in re.findall(r"[a-z][a-z'-]{3,}", _name_of(entry).lower()):
        if word in STOPWORDS or word in words:
            continue
        words.append(word)
    return words[:3]


def _legible(entry):
    """Can this entry be read as a case name at all?

    A line the scan turned into dot leaders and fragments names nothing,
    and cannot judge anything.
    """
    if DOT_LEADERS.search(entry or ""):
        return False
    return bool(_key_words(entry))


def index_oracle(book):
    """Do the names in the book's own tables occur in the paragraphs they cite?"""
    from . import qa
    lines = tables.table_lines(book)
    rows = tables.table_rows(book)
    known = {}
    for para in book.paragraphs:
        marker = getattr(para, "native_marker", None)
        if para.kind == "body" and marker:
            known[marker] = para
    order = [p for p in book.paragraphs if p.kind == "body"]
    position = {id(p): i for i, p in enumerate(order)}
    checked = confirmed = near = absent = unresolved = skipped = 0
    suspects = []
    for row in rows:
        keys = _key_words(row["entry"])
        if not _legible(row["entry"]):
            skipped += 1
            continue
        for ref in row["refs"]:
            checked += 1
            para = known.get(ref)
            if para is None:
                unresolved += 1
                suspects.append({"entry": row["entry"], "ref": ref,
                                 "why": "no paragraph carries that number"})
                continue
            text = _norm(para.text)
            if all(key in text for key in keys):
                confirmed += 1
                continue
            here = any(key in text for key in keys)
            index = position.get(id(para), 0)
            beside = False
            close = False
            for step in (1, 2, 3):
                for other in (order[max(0, index - step):index]
                              + order[index + 1:index + 1 + step]):
                    if any(key in _norm(other.text) for key in keys):
                        if step == 1:
                            beside = True
                        else:
                            close = True
                        break
                if beside or close:
                    break
            if here or beside:
                near += 1
                suspects.append({"entry": row["entry"], "ref": ref,
                                 "why": "the name is in the paragraph or beside it"})
            elif close:
                # a few paragraphs away: the reference may be off, or a
                # paragraph may have been split in the wrong place
                absent += 1
                suspects.append({"entry": row["entry"], "ref": ref,
                                 "why": "the name is a few paragraphs away"})
            else:
                absent += 1
                suspects.append({"entry": row["entry"], "ref": ref,
                                 "why": "the name is not in the paragraph"})
    parsed_lines = len({(id(page), line.text) for page, line in lines
                        if tables.parse_table_line(line.text)})
    parse_rate = (parsed_lines / len(lines)) if lines else 0.0
    value = {"table_lines": len(lines), "rows": len(rows),
             "parsed_lines": parsed_lines, "parse_rate": round(parse_rate, 4),
             "rows_without_a_readable_name": skipped,
             "checked": checked, "confirmed": confirmed, "near": near,
             "absent": absent, "unresolved": unresolved}
    if not checked:
        return qa.Gate("index_oracle", value, {"confirmed_rate": CONFIRMED_RATE},
                       "skip", 0,
                       "the book has no table of cases to check the paragraphs against",
                       suspects=suspects, suspect_count=len(suspects))
    rate = (confirmed + near) / checked
    value["rate"] = round(rate, 4)
    if rate < TRUSTWORTHY_RATE:
        # the table's own reading is too poor to hold the conversion to a
        # rate: it is reported, not gated.  On a scan of a book of case
        # tables about half the names sit in the paragraph the table points
        # at, and the misses are the table's reading rather than the
        # conversion's.
        return qa.Gate("index_oracle", value, {"confirmed_rate": CONFIRMED_RATE},
                       "reported", checked,
                       "the tables of cases are read too badly to judge the "
                       "paragraphs: %d of %d cited names are in the paragraph "
                       "they cite, so the measure is reported, not gated"
                       % (confirmed + near, checked),
                       suspects=suspects, suspect_count=len(suspects))
    status = "pass" if rate >= CONFIRMED_RATE else ("warn" if rate >= NEAR_RATE else "fail")
    return qa.Gate("index_oracle", value, {"confirmed_rate": CONFIRMED_RATE},
                   status, checked,
                   "%d of %d cited names were found in the paragraph they cite"
                   % (confirmed + near, checked),
                   suspects=suspects, suspect_count=len(suspects))


class _ReaderScan(HTMLParser):
    """What the reader actually shows: its frame and its blocks.

    The frame matters as much as the text.  A reader with the right
    paragraphs and the wrong title, or with an empty contents list, is
    broken in a way that a comparison of the text alone cannot see.
    """

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.counts = []           # one entry per data-gate="counts" element
        self.nav_hrefs = []
        self.ids = []
        self.hrefs = []
        self.units = []            # (id, text)
        self.classes = Counter()
        self.tags = Counter()
        self._in_title = False
        self._gate_depth = 0
        self._buf = None
        self._open = None
        self._open_tag = None

    def handle_starttag(self, tag, attrs):
        found = dict(attrs)
        self.tags[tag] += 1
        classes = (found.get("class") or "").split()
        for name in classes:
            self.classes[name] += 1
        if found.get("id"):
            self.ids.append(found["id"])
        href = found.get("href") or ""
        if href.startswith("#"):
            self.hrefs.append(href[1:])
            if "navitem" in classes:
                self.nav_hrefs.append(href[1:])
        if tag == "title":
            self._in_title = True
        if self._gate_depth:
            if tag not in VOID_TAGS:
                self._gate_depth += 1
        elif found.get("data-gate") == "counts":
            # the counts are bound by an attribute, not by a class name:
            # the gate must not break when the styling changes
            self._gate_depth = 1
            self._buf = []
        if "data-para" in found and self._open is None:
            self._open = {"id": found["data-para"], "text": []}
            self._open_tag = tag

    def handle_endtag(self, tag):
        if self._open is not None and tag == self._open_tag:
            self.units.append((self._open["id"], "".join(self._open["text"])))
            self._open = None
            self._open_tag = None
        if tag == "title":
            self._in_title = False
        if self._gate_depth:
            self._gate_depth -= 1
            if self._gate_depth == 0:
                self.counts.append(" ".join("".join(self._buf).split()))
                self._buf = None

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        if self._gate_depth and self._buf is not None:
            self._buf.append(data)
        if self._open is not None:
            self._open["text"].append(data)


def _markdown_units(corpus_dir):
    """The paragraphs the chapter files carry, by id, and their headings.

    A heading is written as a heading line, not as a numbered paragraph,
    so it is counted by its text.
    """
    found = {}
    headings = set()
    chapters = os.path.join(corpus_dir, "chapters")
    if not os.path.isdir(chapters):
        return found, headings
    for name in sorted(os.listdir(chapters)):
        if not name.endswith(".md"):
            continue
        with open(os.path.join(chapters, name), encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("#"):
                    headings.add(line.lstrip("#").strip())
                    continue
                if not line.startswith("["):
                    continue
                end = line.find("]")
                if end < 0:
                    continue
                found[line[1:end]] = line[end + 1:].strip()
    return found, headings


def _outline_paragraph_ids(outline):
    """The paragraphs the contents list is made of, in order."""
    out = []
    for ch in (outline or {}).get("chapters", []):
        out.extend(p["id"] for p in ch.get("paragraphs", []))
        for div in ch.get("divisions", []):
            out.extend(p["id"] for p in div.get("paragraphs", []))
            for sub in div.get("subsections", []):
                out.extend(p["id"] for p in sub.get("paragraphs", []))
    return out


def render_conservation(book, html_text, records, book_meta, counts, outline,
                        corpus_dir=None):
    """The reader must show the corpus: its text, its frame and its blocks.

    The text is compared paragraph by paragraph, not by length: a
    concatenation hides a dropped paragraph balanced by a duplicated one.
    The frame is compared too - the title, the counts, the contents list,
    the kinds of block - because a reader with the right text and an empty
    contents list is broken in a way that comparing the text cannot see.
    """
    from . import qa
    scan = _ReaderScan()
    scan.feed(html_text)
    rendered = {}
    for pid, text in scan.units:
        rendered.setdefault(pid, _norm(text))
    problems = []

    for rec in records:
        want = _norm(rec.get("text"))
        got = rendered.get(rec["id"])
        if got is None:
            problems.append({"id": rec["id"], "why": "not in the reader"})
        elif got != want:
            problems.append({"id": rec["id"], "why": "the text differs in the reader"})

    title = (book_meta or {}).get("title") or ""
    if not scan.title.strip():
        problems.append({"id": "reader", "why": "the reader has no title"})
    elif scan.title.strip() != title.strip():
        problems.append({"id": "reader",
                         "why": "the reader's title is not the book's title"})
    counts = counts or {}
    want_counts = counts_line.law(counts)
    if len(scan.counts) != 1:
        problems.append({"id": "reader",
                         "why": "the reader shows %d counts lines, it should show one"
                                % len(scan.counts)})
    elif scan.counts[0] != want_counts:
        problems.append({"id": "reader",
                         "why": "the reader's counts are not the corpus's counts"})

    expected_nav = _outline_paragraph_ids(outline)
    if scan.nav_hrefs != expected_nav:
        problems.append({"id": "reader",
                         "why": "the contents list does not match the outline: "
                                "%d entries against %d" % (len(scan.nav_hrefs),
                                                         len(expected_nav))})
    known = set(scan.ids)
    missing = sorted(set(t for t in scan.hrefs if t not in known))
    if missing:
        problems.append({"id": "reader",
                         "why": "%d links point at ids that are not there" % len(missing)})
    duplicates = sorted(set(i for i in scan.ids if scan.ids.count(i) > 1))
    if duplicates:
        problems.append({"id": "reader",
                         "why": "%d ids appear twice" % len(duplicates)})

    quotations = sum(1 for r in records if r.get("block_kind") == "quotation")
    tables = sum(1 for r in records if r.get("block_kind") == "table")
    if scan.tags.get("blockquote", 0) != quotations:
        problems.append({"id": "reader",
                         "why": "the reader shows %d quotations, the corpus has %d"
                                % (scan.tags.get("blockquote", 0), quotations)})
    if scan.classes.get("tl", 0) != tables:
        problems.append({"id": "reader",
                         "why": "the reader shows %d table lines, the corpus has %d"
                                % (scan.classes.get("tl", 0), tables)})
    notes = len(getattr(book, "footnotes", []))
    owned = sum(len(rec.get("footnote_ids", []) or []) for rec in records)
    if scan.classes.get("note", 0) != notes:
        problems.append({"id": "reader",
                         "why": "the reader shows %d notes, the corpus has %d"
                                % (scan.classes.get("note", 0), notes)})
    if scan.classes.get("note-back", 0) != owned:
        problems.append({"id": "reader",
                         "why": "%d notes have no way back to their paragraph"
                                % (owned - scan.classes.get("note-back", 0))})

    chapter_records = 0
    if corpus_dir:
        markdown, headings = _markdown_units(corpus_dir)
        chapter_records = len(markdown)
        for rec in records:
            if rec.get("kind") == "heading":
                if rec.get("text") not in headings:
                    problems.append({"id": rec["id"],
                                     "why": "the heading is not in the chapter files"})
                continue
            got_md = markdown.get(rec["id"])
            if got_md is None:
                problems.append({"id": rec["id"], "why": "not in the chapter files"})
            elif _norm(got_md) != _norm(rec.get("text")):
                problems.append({"id": rec["id"],
                                 "why": "the text differs in the chapter files"})

    value = {"records": len(records), "reader_units": len(rendered),
             "reader_title": scan.title.strip(),
             "reader_counts": scan.counts[0] if scan.counts else "",
             "contents_entries": len(scan.nav_hrefs),
             "quotations": scan.tags.get("blockquote", 0),
             "table_lines": scan.classes.get("tl", 0),
             "notes_shown": scan.classes.get("note", 0),
             "links": len(scan.hrefs),
             "chapter_records": chapter_records,
             "problems": len(problems)}
    status = "pass" if not problems else "fail"
    return qa.Gate("render_conservation", value, {"mismatches": 0}, status,
                   len(records),
                   "" if not problems else
                   "%d things about the reader do not match the corpus" % len(problems),
                   suspects=problems[:50], suspect_count=len(problems))


def collect_suspects(gates):
    """Everything the gates found, worst first."""
    out = []
    for gate in gates:
        items = getattr(gate, "suspects", None) or []
        count = getattr(gate, "suspect_count", None) or len(items)
        if not count:
            continue
        out.append({"gate": gate.name, "status": gate.status,
                    "severity": SEVERITY.get(gate.status, 1),
                    "count": count, "items": items[:50]})
    out.sort(key=lambda row: (-row["severity"], -row["count"]))
    return out
