"""Geometry: where the furniture is, and where the footnotes start.

Nothing here reads meaning from words.  The footnote split is a small
per-page optimisation over candidate boundaries, scored on three measured
signals: type size (rendered character width), the book's own footnote
number sequence, and the vertical gap.
"""
import re

FOOTNOTE_NUMBER_RE = re.compile(r"^[^A-Za-z0-9]{0,3}(\d{1,3})[^A-Za-z0-9.]{0,3}(?:\s|$)")
# a numbered paragraph of the book, in the shape the book prints it: "[1.20]"
PARAGRAPH_MARKER_RE = re.compile(r"^\s*\[\s*\d{1,2}\s*\.\s*\d{1,3}(?:\s*\.\s*\d{1,3})?\s*\]")
HEADER_BAND = 42.0          # y below this is the running head
FOOTER_BAND = 48.0          # y above height-this is the foot of the page
MIN_FOOTNOTE_GAP = 13.0      # a visible gap between the body and the notes
# a sentence can end here
TERMINAL = ".!?\"'\u2019\u201d\u2019)\"'"


def split_furniture(page):
    """Take the running head and the folio off the page. Tag, do not delete."""
    head, foot, rest = [], [], []
    for line in page.lines:
        if line.y1 < HEADER_BAND:
            head.append(line)
        elif line.y0 > page.height - FOOTER_BAND and re.fullmatch(r"[0-9ivxlcdm]{1,5}", line.text.strip(), re.I):
            foot.append(line)
        else:
            rest.append(line)
    page.header_lines = head
    page.furniture = foot
    page.lines = rest
    return page


def median(values):
    values = sorted(values)
    if not values:
        return 0.0
    mid = len(values) // 2
    if len(values) % 2:
        return values[mid]
    return (values[mid - 1] + values[mid]) / 2.0


def page_metrics(page):
    """Measured proxies: character width, line pitch, right margin."""
    widths = [ln.char_width for ln in page.lines]
    cw = median(widths)
    y0s = [ln.y0 for ln in page.lines]
    pitch = median([b - a for a, b in zip(y0s, y0s[1:])]) or 10.0
    right = max((ln.x1 for ln in page.lines), default=page.width)
    return cw, pitch, right


def footnote_number(line):
    m = FOOTNOTE_NUMBER_RE.match(line.text)
    return int(m.group(1)) if m else None


def split_footnotes(page, expected_next=None, exclude=None):
    """Choose the boundary between the body and the notes at the foot.

    Three signals, in this order of trust:

    * the book's own footnote numbering - the notes at the foot carry the
      numbers that continue the chapter's sequence, and that sequence is
      intact even where the OCR has mangled the words;
    * justification - body lines are justified to the right margin, notes are
      ragged, so the notes start after the last justified line;
    * type size and the vertical gap.

    Block quotations are set smaller than the body, so size alone cannot
    separate them from notes; the number and the margin can.
    """
    if not page.lines:
        return
    cw, pitch, right = page_metrics(page)
    lower = page.height * 0.45

    justified = [i for i, ln in enumerate(page.lines) if right and ln.x1 >= right * 0.93]

    exclude = exclude or set()
    candidates = []
    for i, line in enumerate(page.lines):
        if line.y0 < lower or id(line) in exclude:
            continue
        if footnote_number(line) is not None or line.char_width < cw * 0.93:
            candidates.append(i)
    if not candidates:
        page.body = list(page.lines)
        page.footnotes = []
        return

    def score(i):
        below = page.lines[i:]
        if not below:
            return -1e9
        small_below = sum(1 for ln in below if ln.char_width < cw * 0.93) / len(below)
        s = 2.0 * small_below
        nums = [footnote_number(ln) for ln in below]
        nums = [x for x in nums if x is not None]
        if nums and expected_next is not None:
            if nums[0] == expected_next:
                s += 6.0
            elif expected_next <= nums[0] <= expected_next + 5:
                s += 3.0
            else:
                s -= 2.0
        if i > 0:
            gap = page.lines[i].y0 - page.lines[i - 1].y1
            s += min(gap / pitch, 3.0) / 3.0
        else:
            s -= 1.0
        return s

    # Two independent signals, and the page is split where they agree.
    #
    # 1. The layout: the notes at the foot are separated from the body by a
    #    visible gap, bigger than the line pitch.
    # 2. The book: the notes carry the numbers that continue the chapter's
    #    sequence, and that sequence survives even where the OCR has mangled
    #    the words.
    lower = page.height * 0.45
    gap_split = len(page.lines)
    best_gap = 0.0
    for i in range(1, len(page.lines)):
        if page.lines[i].y0 < lower:
            continue
        gap = page.lines[i].y0 - page.lines[i - 1].y1
        if gap > best_gap:
            best_gap, gap_split = gap, i

    seq_split = None
    for i, ln in enumerate(page.lines):
        if id(ln) in exclude:
            continue
        n = footnote_number(ln)
        if n is None:
            continue
        if expected_next is None or (expected_next <= n <= expected_next + 5):
            seq_split = i
            break

    if seq_split is not None and page.lines[seq_split].y0 > page.height * 0.55:
        # the book's own numbering says where the notes start
        start = seq_split
    elif best_gap >= MIN_FOOTNOTE_GAP:
        start = gap_split
    else:
        page.body = list(page.lines)
        page.footnotes = []
        return

    # notes whose number the OCR lost sit above the first readable one
    limit = max(0, start - 12)
    while start > limit:
        ln = page.lines[start - 1]
        if id(ln) in exclude:
            break
        if PARAGRAPH_MARKER_RE.match(ln.text):
            # a numbered paragraph of the book is body text, whatever its
            # width: the notes cannot start above it, or the paragraphs it
            # introduces would be swallowed by the notes
            break
        ragged = bool(right) and ln.x1 < right * 0.90
        if ragged or ln.char_width < cw * 0.93:
            start -= 1
        else:
            break
    # The boundary is wrong if a numbered paragraph of the book sits in the
    # notes, or if the body's last line runs on: in both cases the notes
    # start lower, at the first line that carries a note number.  This
    # happens when the gap between body and notes is not where the layout
    # thinks it is, and the note numbers on the page then match nothing.
    runs_on = True
    if start > 0:
        tail = page.lines[start - 1].text.rstrip()
        runs_on = bool(tail) and (tail[-1] in TERMINAL or tail.endswith("-"))
    swallowed = any(PARAGRAPH_MARKER_RE.match(ln.text)
                    for ln in page.lines[start:])
    if (not runs_on or swallowed) and start < len(page.lines):
        for k in range(start, len(page.lines)):
            if footnote_number(page.lines[k]) is not None:
                start = k
                break

    page.body = page.lines[:start]
    page.footnotes = page.lines[start:]
