#!/usr/bin/env python3
"""book2corpus/projection.py - the part of a chapter where the terms live.

Written 26 Nov 2026 by MCode, following the ruling of Claude Opus 5.5 on the
corpus-wide term index (26 November 2026), and the coding practice of the
s2n repository: a header that says what the file is and where the idea came
from, and output that is byte-for-byte the same on every run.

The model cannot read the corpus: 42 books, 106 million characters.  So a
chapter is reduced to a PROJECTION - the parts of the chapter where terms
actually live - and the model names terms from the projection alone.  A
heading, a caption, a glossary line, the sentence that defines something,
an emphasised phrase and the first sentence of a paragraph: those are the
places where a term can be shown to be, and the projection is only those
places.

THE RULES, as the ruling of Claude Opus 5.5 left them (26 November 2026):

  GLOSSARY LINE  a term, a colon and a gloss: the part before the colon
    is one to four words, the whole line is at most a hundred characters,
    the line does not begin with Source, See, Note, Per, Cf or a footnote
    marker, and the first word is capitalised unless the line is bold or
    italic.  At most eighty of them to a chapter, spread over it.

  DEFINITION  a sentence that defines something: the pattern (means, is
    defined as, refers to, "X" is, is called, is known as, is termed, for
    the purposes of) stands within the first eight words, the term it
    defines is at most six words, the sentence is at most 250 characters,
    and the sentence does not begin with a footnote marker, with a
    lower-case word or with a connective.  No cap: there are few of them.

  TOPIC ITEM  the first sentence of a paragraph, at most 120 characters,
    and only where the paragraph is not the furniture of the book: a line
    with "===" in it, a line shorter than 25 characters, a line written in
    capitals, a running head (a line that repeats more than three times
    in the book) and the front-matter strings are the furniture of the
    book, not its words.  At most sixty of them to a chapter, spread over
    it: the opening of a chapter is its introduction and its recap, and
    the middle of it is where the chapter is about what it says.

  HEADING, CAPTION, EMPHASIS  as they were, and uncapped: they are the
    two per cent of the chapter that is worth reading.

  PACKING  at most 4,000 projection tokens to a call, so that one call
    covers one chapter: the cut is at the headings of level two, then at
    the headings of level three, then at the item boundaries, and an item
    is never cut in half.

The reduction is done here, in code, and it is deterministic: the same
chapter gives the same projection, byte for byte, on every run.  THE MODEL
PROPOSES, CODE PROVES - the model may say that a phrase is a term, and
this module is where the term is looked for in the text.
"""
import re

from book2corpus import debris

# the version of the projection, so a change of the rules is visible in
# the artefacts that were built with them
PROJECTION_VERSION = 2

# the packing limit, in projection tokens, and the token estimate: a
# token is four characters, and a part of a token counts as one
PACK_TOKENS = 4000
CHARS_PER_TOKEN = 4

# the longest topic sentence and the longest definition window
MAX_TOPIC = 120
MAX_WINDOW = 250

# the longest emphasised phrase that is worth keeping
MAX_EMPHASIS = 80

# how many of the capped kinds a chapter keeps
TOPIC_CAP = 60
GLOSSARY_CAP = 80

# a heading of the book: four levels are the book's own, deeper ones are
# not headings of it
HEADING_RE = re.compile(r"^(#{1,4})\s+(.*)$")
DEEP_HEADING_RE = re.compile(r"^#{5,}\s+")

# a caption, and the label and the number that stand in front of it
CAPTION_RE = re.compile(r"^(?:Fig(?:ure)?|Table|Diagram)\.?\s*\d")
CAPTION_LABEL_RE = re.compile(r"^(?:Fig(?:ure)?|Table|Diagram)\.?\s*\d+(?:[.\-_]\d+)*[a-z]?\s*[:.\-]?\s*")

# a glossary line: the term, a colon, the gloss
GLOSSARY_RE = re.compile(r"^([^:]{1,80}):\s")
GLOSSARY_MAX = 100
GLOSSARY_TERM_WORDS = 4

# the words that a glossary line does not begin with
GLOSSARY_BLOCKERS = ("source", "see", "note", "per", "cf")

# a footnote marker at the head of a line: "[4]"
FOOTNOTE_RE = re.compile(r"^\[\d+\]")

# the end of a topic sentence: a terminator, white space, a capital
TOPIC_END_RE = re.compile(r"[.!?]\s+[A-Z]")

# the phrases that carry a definition
DEFINITION_PATTERNS = (
    re.compile(r"\bmeans\b", re.I),
    re.compile(r"\bis defined as\b", re.I),
    re.compile(r"\brefers to\b", re.I),
    re.compile(r"\bis called\b", re.I),
    re.compile(r"\bis known as\b", re.I),
    re.compile(r"\bfor the purposes of\b", re.I),
    re.compile(r"\bis termed\b", re.I),
)

# the quoted term of a definition: '"Duty of Care" is ...'
QUOTED_TERM_RE = re.compile(r'"([^"]{1,80})"\s+is\b')

# how far into a sentence a definition pattern may stand, how many words
# the term it defines may have, how long the sentence may be
DEFINITION_WINDOW = 8
DEFINITION_TERM_WORDS = 6
DEFINITION_MAX = 250

# the connectives a definition does not begin with
CONNECTIVES = ("quite", "however", "by", "in", "apart")

# the furniture of a book: the page marker, the shortest a line may be,
# the strings of the front matter, and the times a running head repeats
FURNITURE_MARK = "==="
FURNITURE_MIN = 25
FRONT_MATTER = ("front matter", "title pages", "table of", "preface", "contents")
RUNNING_HEAD_TIMES = 3

# an emphasised phrase: the markers are stripped from it
EMPHASIS_RE = re.compile(r"\*\*([^*\n]+)\*\*|__([^_\n]+)__")

# the credit phrases the caption rule names
CREDIT_PREFIXES = ("source:", "courtesy of", "adapted from")

# the chapters that are not named from: they hold other books' terms
EXCLUDED_RE = re.compile(
    r"^\d*\.?\s*(References|Bibliography|Index|Works Cited|Further Reading)\b", re.I)


def excluded_chapter(name, title=""):
    """True when the chapter must not be named from.

    A references section, a bibliography, an index and a further-reading
    list are made of other books' terms, not this book's; a term found
    there is not a term of the book.  The test is on the file name and on
    the chapter's own first heading, so "26 References.md" and a chapter
    headed "References" are both excluded, and a normal chapter is not.
    """
    for candidate in (name, title):
        text = (candidate or "").strip().lstrip("#").strip()
        if EXCLUDED_RE.match(text):
            return True
    return False


def furniture_lines(text):
    """The lines of a book that are not its words: the page furniture and the
    running heads.

    A line is furniture when it contains "===", when it is shorter than 25
    characters, when it is mostly capital letters, when it repeats more
    than 3 times in the text, or when it is one of the front-matter
    strings ("Front matter", "Title pages", "Table of", "Preface",
    "Contents").  The returned set holds the STRIPPED line text, so a
    caller can drop a line by comparing stripped lines.

    The running head is counted over the text that is given, so the same
    helper serves a whole book and a single chapter, and both give the
    same answer for the same text.
    """
    lines = (text or "").splitlines()
    counts = {}
    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        counts[stripped] = counts.get(stripped, 0) + 1
    out = set()
    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        if _is_furniture(stripped, counts[stripped]):
            out.add(stripped)
    return frozenset(out)


def strip_furniture(text, furniture=None):
    """The text with its furniture lines removed.  When furniture is None it
    is computed from the text itself.  The line structure is otherwise kept.
    """
    text = text or ""
    if furniture is None:
        furniture = furniture_lines(text)
    lines = text.split("\n")
    return "\n".join(line for line in lines if line.strip() not in furniture)


def build(text, title=""):
    """The projection of one chapter: the parts of it where terms live.

    The items come in the order of the text, and the same item is kept
    once - the first one.  A line that carries a heading, a caption or a
    glossary entry ends the paragraph it stands in, so those lines are
    read once, as the one item they are.  The title is accepted so that
    a caller may pass the chapter's own heading with its text; it is not
    emitted, because the heading in the text is the heading item.

    The furniture of the book is taken out before the paragraphs are
    made: a line of the furniture does not stand in a paragraph and does
    not break the one it stands in.

    The two kinds that are capped - the topic items and the glossary lines
    - are capped when the whole chapter has been read, and the ones that
    are kept are spread over the chapter rather than taken from its
    beginning: the opening of a chapter is its introduction and its recap,
    and the spread reaches the end of the chapter, which is where the
    chapter is about what it says.
    """
    records = []
    seen = set()
    buffer = []
    furniture = furniture_lines(text)
    order = 0

    def emit(kind, body, level=None):
        """One item, if it is worth keeping and not already kept."""
        nonlocal order
        body = (body or "").strip()
        if not body:
            return
        key = (kind, body)
        if key in seen:
            return
        seen.add(key)
        order += 1
        records.append((order, kind, body, level))

    def flush():
        """The paragraph that has been read, as the items it gives."""
        if not buffer:
            return
        paragraph = " ".join(part for part in buffer if part)
        buffer[:] = []
        if not paragraph:
            return
        # the topic sentence is the paragraph's own beginning, so it comes
        # first; the definitions and the emphasised phrases follow in the
        # order they stand in the paragraph
        emit("topic", _topic(paragraph))
        pieces = []
        for start, sentence in _sentences(paragraph):
            window = _definition(sentence)
            if window is not None:
                pieces.append((start, 2, "definition", window))
        for start, span in _emphasis(paragraph):
            pieces.append((start, 1, "emphasis", span))
        pieces.sort(key=lambda piece: (piece[0], piece[1]))
        for _start, _rank, kind, body in pieces:
            emit(kind, body)

    for line in (text or "").splitlines():
        stripped = line.strip()
        if not stripped:
            flush()
            continue
        heading = HEADING_RE.match(stripped)
        if heading:
            flush()
            emit("heading", heading.group(2), len(heading.group(1)))
            continue
        if DEEP_HEADING_RE.match(stripped):
            # deeper than four hashes is not a heading of this book
            flush()
            continue
        if CAPTION_RE.match(stripped):
            flush()
            emit("caption", _caption(stripped))
            continue
        if _is_glossary(stripped):
            flush()
            emit("glossary", stripped)
            continue
        if stripped in furniture:
            # the page furniture and the running heads are not the words
            # of the book, and they do not break the paragraph they
            # stand in
            continue
        buffer.append(stripped)
    flush()

    # the caps are applied at the end, so the items that are kept are
    # spread over the whole chapter and not taken from its beginning
    dropped = set()
    for kind, cap in (("topic", TOPIC_CAP), ("glossary", GLOSSARY_CAP)):
        slots = [index for index, record in enumerate(records)
                 if record[1] == kind]
        if len(slots) <= cap:
            continue
        keep = {slots[position] for position in _spread(len(slots), cap)}
        dropped.update(index for index in slots if index not in keep)

    items = []
    for index, (_order, kind, body, level) in enumerate(records):
        if index in dropped:
            continue
        item = {"kind": kind, "text": body}
        if level is not None:
            item["level"] = level
        items.append(item)
    return items


def pack(items, limit=PACK_TOKENS):
    """The calls the projection is split into, each one within the limit.

    The items are cut into pieces at the headings of level two, and the
    pieces are packed in order into calls; a piece that is too big on its
    own is cut at its headings of level three, and a sub-piece that is
    still too big is cut at the item boundaries.  An item is never cut
    in half: an item that is longer than the limit is a call of its own.
    """
    calls = []
    current = []
    current_tokens = 0

    def flush():
        """The call that has been filled, if it holds anything."""
        nonlocal current, current_tokens
        if current:
            calls.append(current)
        current = []
        current_tokens = 0

    def add(group):
        """A group of items, in a call of its own when it does not fit."""
        nonlocal current, current_tokens
        group_tokens = tokens(group)
        if current and current_tokens + group_tokens > limit:
            flush()
        current.extend(group)
        current_tokens += group_tokens

    for piece in _pieces(items, 2):
        if tokens(piece) <= limit:
            add(piece)
            continue
        # a piece that does not fit on its own starts a new call, and it
        # is cut at the headings of level three
        flush()
        for sub in _pieces(piece, 3):
            if tokens(sub) <= limit:
                add(sub)
                continue
            flush()
            for group in _groups(sub, limit):
                add(group)
    flush()
    return calls


def tokens(items):
    """The token estimate of a list of items: four characters to a token."""
    return sum(_item_tokens(item) for item in items)


def law_projection(paragraphs):
    """The projection of a law code: its sections and what it defines.

    The law corpora have paragraphs and no chapters, so the projection is
    built from the section path of each paragraph: one heading for each
    element of the path, and then the paragraph itself, in full, when it
    defines something.  The paragraphs are taken in the order given, and
    the same item is kept once in each chapter.
    """
    items = []
    seen = {}
    for record in paragraphs or []:
        marks = seen.setdefault(record.get("chapter") or "", set())
        for element in record.get("section_path") or []:
            body = (element or "").strip()
            if not body:
                continue
            _push(items, marks, {"kind": "heading", "text": body, "level": 1})
        body = (record.get("text") or "").strip()
        if not body:
            continue
        if any(pattern.search(body) for pattern in DEFINITION_PATTERNS):
            _push(items, marks, {"kind": "definition", "text": body})
    return items


def _is_furniture(line, count):
    """True when a line is the furniture of the book and not its words.

    The count is the number of times the line stands in the text that was
    given, so the same helper serves a whole book and a single chapter.
    """
    if FURNITURE_MARK in line:
        return True
    if len(line) < FURNITURE_MIN:
        return True
    if _mostly_capitals(line):
        return True
    if count > RUNNING_HEAD_TIMES:
        return True
    if _front_matter(line):
        return True
    return False


def _mostly_capitals(line):
    """True when a line is written in capitals rather than in words.

    The letters of the line are counted, and the capitals among them: a
    line of at least three letters of which four in five are capitals is
    a line in capitals, and not a sentence of the book.  The arithmetic
    is in whole numbers, so the answer is the same on every run.
    """
    letters = [char for char in line if char.isalpha()]
    if len(letters) < 3:
        return False
    capitals = sum(1 for char in letters if char.isupper())
    return capitals * 5 >= len(letters) * 4


def _front_matter(line):
    """True when a line belongs to the front matter of the book."""
    low = line.lower()
    for phrase in FRONT_MATTER:
        if low.startswith(phrase):
            return True
    return False


def _is_glossary(line):
    """True when a line is a glossary line: a term, a colon and a gloss.

    The part before the colon is one to four words, the whole line is at
    most a hundred characters, the line does not begin with Source, See,
    Note, Per, Cf or a footnote marker, and the first word is capitalised
    unless the line is bold or italic.
    """
    if len(line) > GLOSSARY_MAX:
        return False
    found = GLOSSARY_RE.match(line)
    if not found:
        return False
    words = found.group(1).split()
    if not 1 <= len(words) <= GLOSSARY_TERM_WORDS:
        return False
    if FOOTNOTE_RE.match(line):
        return False
    if words[0].rstrip(".").lower() in GLOSSARY_BLOCKERS:
        return False
    if line.startswith("**") or line.startswith("*"):
        return True
    return words[0][:1].isupper()


def _definition(sentence):
    """The definition of a sentence, or None when it does not define one.

    The pattern stands within the first eight words, the term it defines
    is at most six words, the sentence is at most 250 characters, and the
    sentence does not begin with a footnote marker, with a lower-case
    word or with a connective.
    """
    text = (sentence or "").strip()
    if not text or len(text) > DEFINITION_MAX:
        return None
    if FOOTNOTE_RE.match(text):
        return None
    word = _first_word(text)
    if word is None:
        return None
    if word[:1].islower():
        return None
    if word.rstrip(".").lower() in CONNECTIVES:
        return None
    for pattern in DEFINITION_PATTERNS:
        found = pattern.search(text)
        if not found:
            continue
        head = len(text[:found.start()].split())
        if head >= DEFINITION_WINDOW:
            continue
        if head > DEFINITION_TERM_WORDS:
            continue
        return _window(text)
    quoted = QUOTED_TERM_RE.search(text)
    if quoted:
        if len(text[:quoted.start()].split()) < DEFINITION_WINDOW:
            if len(quoted.group(1).split()) <= DEFINITION_TERM_WORDS:
                return _window(text)
    return None


def _first_word(text):
    """The first word of a text: the run of letters and digits in it."""
    found = re.search(r"[A-Za-z0-9]+", text)
    if not found:
        return None
    return found.group(0)


def _spread(count, cap):
    """The positions of at most cap items of count, spread evenly over them.

    The stride is the count over the cap, so the items that are kept
    reach the end of the chapter and not only its beginning.  The
    arithmetic is in whole numbers, so the same chapter gives the same
    items on every run.
    """
    if cap <= 0:
        return []
    if count <= cap:
        return list(range(count))
    return [(position * count) // cap for position in range(cap)]


def _item_tokens(item):
    """The tokens of one item: its text, four characters to a token."""
    text = (item or {}).get("text") or ""
    return (len(text) + CHARS_PER_TOKEN - 1) // CHARS_PER_TOKEN


def _pieces(items, level):
    """The items cut into pieces at each heading of this level.

    A piece is the heading and everything after it, up to the next
    heading of the same level.
    """
    pieces = []
    current = []
    for item in items:
        if item.get("kind") == "heading" and item.get("level") == level and current:
            pieces.append(current)
            current = []
        current.append(item)
    if current:
        pieces.append(current)
    return pieces


def _groups(items, limit):
    """The items cut into groups that fit, at the item boundaries.

    An item that is longer than the limit is a group of its own: it is
    never cut in half.
    """
    groups = []
    current = []
    current_tokens = 0
    for item in items:
        item_tokens = _item_tokens(item)
        if current and current_tokens + item_tokens > limit:
            groups.append(current)
            current = []
            current_tokens = 0
        current.append(item)
        current_tokens += item_tokens
    if current:
        groups.append(current)
    return groups


def _push(items, marks, item):
    """One item, if it is not already in this chapter."""
    key = (item["kind"], item["text"])
    if key in marks:
        return
    marks.add(key)
    items.append(item)


def _topic(paragraph):
    """The topic item of a paragraph: its first sentence, at most a hundred
    and twenty characters.

    The first sentence ends at a terminator that is followed by white
    space and a capital letter, and only when that happens within the
    hundred and twenty characters; otherwise the paragraph is cut at a
    hundred and twenty characters, on a word boundary.
    """
    found = TOPIC_END_RE.search(paragraph)
    if found and found.start() < MAX_TOPIC:
        text = paragraph[:found.start() + 1].strip()
    else:
        text = paragraph.strip()
    if len(text) <= MAX_TOPIC:
        return text
    cut = text[:MAX_TOPIC]
    space = cut.rfind(" ")
    if space > 0:
        cut = cut[:space]
    return cut.strip()


def _sentences(text):
    """The sentences of a text, with where each one starts.

    A terminator followed by white space ends a sentence; an initial
    ("J. Smith") does not.
    """
    out = []
    start = 0
    for found in re.finditer(r"[.!?]+(?=\s)", text):
        end = found.end()
        if re.search(r"\b[A-Z]\.$", text[start:end]):
            continue
        out.append((start, text[start:end].strip()))
        start = end
        while start < len(text) and text[start].isspace():
            start += 1
    tail = text[start:].strip()
    if tail:
        out.append((start, tail))
    return out


def _window(sentence):
    """The sentence, or its first two hundred and fifty characters."""
    text = (sentence or "").strip()
    if len(text) <= MAX_WINDOW:
        return text
    return text[:MAX_WINDOW].rstrip()


def _emphasis(text):
    """The emphasised phrases of a text, with where each one starts.

    A phrase longer than eighty characters is not kept: it is a run of
    text, not a term.
    """
    out = []
    for found in EMPHASIS_RE.finditer(text):
        span = found.group(1)
        if span is None:
            span = found.group(2)
        span = span.strip()
        if span and len(span) <= MAX_EMPHASIS:
            out.append((found.start(), span))
    return out


def _caption(line):
    """The caption's own words: without the label, the number and the
    credit at its end."""
    text = CAPTION_LABEL_RE.sub("", line, count=1).strip()
    return _without_credit(text)


def _without_credit(text):
    """The caption without the run of source and credit at its end."""
    out = text
    while out:
        cut = _credit_cut(out)
        if cut is None:
            return out.strip()
        out = out[:cut].strip()
    return ""


def _credit_cut(text):
    """Where the run of credit and source begins in a caption, or None.

    A phrase of the boilerplate ends the caption only where it begins a
    sentence: the words of the caption come first, and the credit and
    the source are what follow them.
    """
    low = text.lower()
    best = None
    for marker in _credit_markers():
        start = 0
        while True:
            found = low.find(marker, start)
            if found < 0:
                break
            if found == 0:
                if not _looks_like_a_label(text, marker):
                    start = found + 1
                    continue
            elif not _after_a_sentence(text, found):
                start = found + 1
                continue
            if best is None or found < best:
                best = found
            break
    return best


def _credit_markers():
    """The phrases that end a caption: the credit and the source."""
    out = set(CREDIT_PREFIXES)
    for phrase in debris.FIGURE_BOILERPLATE or ():
        text = (phrase or "").strip().lower()
        if text:
            out.add(text)
    return frozenset(out)


def _looks_like_a_label(text, marker):
    """True when the phrase at the head of a caption looks like a label.

    A caption that begins with an ordinary word is never emptied by a
    phrase that happens to be in the boilerplate list; only a label -
    "Source:", "Courtesy of", "Photo:" - takes the whole caption with
    it.
    """
    if marker in CREDIT_PREFIXES:
        return True
    if marker.endswith(":"):
        return True
    rest = text[len(marker):].lstrip()
    return rest.startswith("of ") or rest.startswith("by ")


def _after_a_sentence(text, pos):
    """True when a clause begins here: a sentence ended just before."""
    head = text[:pos].rstrip()
    return bool(head) and head[-1] in ".!?"
