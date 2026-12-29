"""Structure: chapters, the marker spine, headings, paragraphs, footnotes.

The book's own paragraph numbers are the spine everything hangs off: they
are clean in the OCR even where the words are not, and they are how the
book's own subject index and tables cite passages, so they double as the
citation scheme.
"""
import re
from collections import Counter

from .ir import Chapter, Paragraph

ROMAN_HEAD_RE = re.compile(r"^([IVXL1lU]{1,6})\.\s+(.*)$")
SUPERSCRIPT_RE = re.compile(r"(?<=[A-Za-z0-9\)\]\u2019\u201d])[*\u00bb\u00ae!\u00b0?]{2,}")
CHAPTER_RE = re.compile(r"^Chapter\s+(\d{1,2})\s*$")

OPEN_BRACKETS = "[("
CLOSE_BRACKETS = "])"
DIGITS = "0123456789"


def marker_candidate(text):
    """The paragraph marker a line starts with, if it starts with one.

    Written as plain shape tests, not as a regular expression: a regular
    expression can be broken by an escaping mistake and then stops matching
    without saying why.  The book prints its paragraph numbers bracketed and
    dotted ("[1.20]"); the OCR turns a bracket into a parenthesis, drops
    one, or leaves a stray letter, and a line that holds nothing but a
    marker ("3.106.") is a marker too.
    """
    s = text.strip()
    i = 1 if s[:1] and s[0] in OPEN_BRACKETS else 0
    j = i
    while j < len(s) and s[j] in DIGITS:
        j += 1
    if j == i or s[j:j + 1] != ".":
        return None
    k = j + 1
    while k < len(s) and s[k] in DIGITS:
        k += 1
    if not 2 <= k - (j + 1) <= 3:
        return None
    third = None
    m = k
    if s[m:m + 1] == ".":
        n = m + 1
        while n < len(s) and s[n] in DIGITS:
            n += 1
        if 1 <= n - (m + 1) <= 3:
            third = int(s[m + 1:n])
            m = n
    if s[m:m + 1].isalpha() and s[m + 1:m + 2] and s[m + 1] in CLOSE_BRACKETS:
        m += 1
    closed = s[m:m + 1] != "" and s[m] in CLOSE_BRACKETS
    bare = s[m:].strip() in ("", ".")
    if not (i or closed or bare):
        return None
    if closed:
        end = m + 1
    elif bare:
        end = len(s)
    else:
        end = k
    return {"chapter": int(s[i:j]), "number": int(s[j + 1:k]),
            "third": third, "end": end, "bare": bare}


def strip_marker(text):
    """The text of a line without the marker it opens with."""
    s = text.lstrip()
    cand = marker_candidate(s)
    if not cand:
        return text
    return s[cand["end"]:].strip()


def marker_of(line):
    cand = marker_candidate(line.text)
    if not cand:
        return None
    parts = [str(cand["chapter"]), str(cand["number"])]
    if cand["third"] is not None:
        parts.append(str(cand["third"]))
    return ".".join(parts)


def longest_increasing_run(candidates):
    """The longest run of markers whose numbers only go forwards.

    The book numbers its paragraphs in order, so a marker that goes
    backwards is not one of them: it is a cross-reference in the back
    matter, and it must not become a paragraph.  Returns the positions to
    keep.
    """
    if not candidates:
        return set()
    tails, tail_at, prev = [], [], []
    for index, cand in enumerate(candidates):
        key = (cand["chapter"], cand["number"])
        pos = 0
        while pos < len(tails) and tails[pos] < key:
            pos += 1
        if pos == len(tails):
            tails.append(key)
            tail_at.append(index)
        else:
            tails[pos] = key
            tail_at[pos] = index
        prev.append(tail_at[pos - 1] if pos else None)
    keep = set()
    node = tail_at[-1] if tail_at else None
    while node is not None:
        keep.add(node)
        node = prev[node]
    return keep


MARKER_FIXTURES = [
    ("[1.20] The same principle", "1.20"),
    ("(13.137] An example of a case", "13.137"),
    ("[11.44) To a large extent", "11.44"),
    ("[12.158A] For the plea to arise", "12.158"),
    ("1.131] It is clear that", "1.131"),
    ("3.106.", "3.106"),
    ("1.102-1.104 basic rules where breakdown", None),
    ("1,000 vials at $64 was an offer", None),
    ("16.01, 16.44 Murray v BSP", None),
]


def self_test():
    """The marker rules, checked before anything else is built.

    A rule that quietly stops matching leaves the corpus without its
    citation scheme, and the conservation gate still passes: the text is all
    there, in the wrong shape.  So the shapes are checked first.
    """
    for text, want in MARKER_FIXTURES:
        got = marker_of(type("L", (), {"text": text}))
        if got != want:
            raise AssertionError("the marker of %r is %r, not %r" % (text, got, want))
    return True


def division_candidate(text):
    """(value, raw_numeral, title) if the line looks like a division."""
    m = ROMAN_HEAD_RE.match(text)
    if not m:
        return None
    value = roman_value(m.group(1))
    if not value:
        return None
    return value, m.group(1), trim_junk(m.group(2).strip())


def roman_value(token):
    token = token.strip()
    if token in ROMAN_OCR:
        return ROMAN_OCR[token]
    vals = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100, "D": 500, "M": 1000}
    if not token or any(c not in vals for c in token):
        return None
    total = 0
    prev = 0
    for c in reversed(token):
        v = vals[c]
        total += -v if v < prev else v
        prev = max(prev, v)
    return total


ROMAN_OCR = {"I": 1, "Il": 2, "II": 2, "Ill": 3, "III": 3, "IV": 4, "V": 5,
             "Vl": 6, "VI": 6, "VIl": 7, "VII": 7, "U": 2, "Ul": 2, "Ull": 3,
             "VIII": 8, "IX": 9, "X": 10, "Xl": 11, "XI": 11, "XII": 12}

ROMAN = [(1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"),
         (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"),
         (5, "V"), (4, "IV"), (1, "I")]


def canonical_roman(value):
    """The book's own numeral, written the way the book writes it."""
    out = []
    for number, glyph in ROMAN:
        while value >= number:
            out.append(glyph)
            value -= number
    return "".join(out)


JUNK_TAIL_RE = re.compile(r"\s(?:\d+\.\d+[\d.]*|\.{2,}>\.|\||\bor\b\s+see\b).*", re.I)


def trim_junk(text):
    """Cut the OCR noise that trails a heading (page numbers, dot leaders)."""
    return JUNK_TAIL_RE.sub("", text).strip()


def detect_chapters(pages):
    """A chapter opens on a page whose first line is 'Chapter N'."""
    chapters = []
    for i, page in enumerate(pages):
        for ln in page.lines[:3]:
            m = CHAPTER_RE.match(ln.text.strip())
            if m:
                title = ""
                for nxt in page.lines[page.lines.index(ln) + 1:page.lines.index(ln) + 3]:
                    title = nxt.text.strip()
                    break
                chapters.append(Chapter(number=int(m.group(1)), title=title, start_leaf=page.leaf))
                break
    for k, ch in enumerate(chapters):
        ch.end_leaf = chapters[k + 1].start_leaf - 1 if k + 1 < len(chapters) else len(pages) - 1
    return chapters


def majority_title(chapter_pages, fallback):
    """The running head votes: most pages of a chapter carry its title.

    The opening page's own title wins when it is clean; the running head often
    carries the marginal paragraph number as well.
    """
    opening = (fallback or "").strip()
    if opening and not re.search(r"\[\d", opening):
        return opening
    votes = Counter(p.header for p in chapter_pages if p.header and p.header != "Contract Law")
    if not votes:
        return opening
    best = votes.most_common(1)[0][0]
    best = re.sub(r"\s*\[?\d[\d.]*\]?\s*$", "", best).strip()
    return best or opening


def build_vocabulary(pages):
    """Word forms seen in the book, used to decide hyphenation."""
    hyphenated = Counter()
    joined = Counter()
    for page in pages:
        for ln in page.lines:
            for tok in ln.text.split():
                t = tok.strip(".,;:()[]'\"\u201c\u201d\u2018\u2019*\u00bb\u00ae!\u00b0?")
                if not t:
                    continue
                low = t.lower()
                if "-" in low:
                    hyphenated[low] += 1
                    joined[low.replace("-", "")] += 1
                elif any(ch.isalpha() for ch in low):
                    joined[low] += 1
    return hyphenated, joined


def join_lines(pieces, hyphenated=None, joined=None, strict=False):
    """Join wrapped lines, undoing the hyphen the printer broke on.

    The hyphen is only dropped when the joined form is attested elsewhere in
    the book, so a real compound keeps its hyphen - unless the source is
    digital and the line breaks are the printer's own.
    """
    hyphenated = hyphenated or {}
    joined = joined or {}
    out = ""
    for piece in pieces:
        piece = piece.strip()
        if not piece:
            continue
        if not out:
            out = piece
            continue
        if out.endswith("-") and piece[:1].islower():
            if hyphenate_ok(out, piece, hyphenated, joined, strict=strict):
                out = out[:-1] + piece
            else:
                out = out + piece
        else:
            out = out + " " + piece
    return re.sub(r"\s+", " ", out).strip()


def hyphenate_ok(prefix, nextword, hyphenated, joined, strict=False):
    """Decide a broken hyphen.  True means the hyphen is dropped.

    In a scan the hyphen is dropped only when the joined form is attested
    elsewhere, because the scan's own line breaks are guesses.  In a digital
    book the line breaks are the printer's, so the hyphen goes unless the
    hyphenated form is attested as a word in its own right.
    """
    stem = prefix.rstrip("-").lower()
    if not stem or not nextword[:1].isalpha():
        return False
    tail = nextword.lower().rstrip(".,;:")
    if hyphenated.get(stem + "-" + tail, 0):
        return False         # the hyphenated form is attested: keep the hyphen
    if joined.get(stem + tail, 0):
        return True          # the joined form is attested: drop the hyphen
    return strict           # unattested: digital books take the joined form


def is_heading_slot(line, page, pitch, right, next_is_marker, next_roman, next_is_heading=False):
    """Decide whether a line is a heading.

    Two shapes occur in this book, and they are told apart by what follows:
    a section heading is a Roman numeral and an upper-case title; a
    sub-heading is a short capitalised line that is immediately followed by
    the marker of the paragraph it introduces.  Body lines are justified to
    the right margin, so a heading stops well short of it.
    """
    text = line.text.strip()
    if not text or len(text) > 60:
        return None
    m = ROMAN_HEAD_RE.match(text)
    if m:
        return None
    if not (next_is_marker or next_is_heading):
        return None
    if len(text.split()) > 9 or not text[0].isupper():
        return None
    if text[-1] in ".,;:!?":
        return None
    if right and line.x1 > right * 0.92:
        return None
    return ("h3", text, None)
