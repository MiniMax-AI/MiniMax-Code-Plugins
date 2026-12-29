#!/usr/bin/env python3
"""book2corpus/debris.py - the debris of a book, and the one way of asking
whether a phrase is in a text.

Written 26 Nov 2026 by MCode, following the term index of the corpus: the
rule-based extraction was offering the corpus its own furniture as
concepts - "bottom right", "arrow pointing", "(London: Routledge, 1998)" -
so the furniture is taken out first, and the terms are taken out of what
is left.

The principle under all of it: THE MODEL PROPOSES, CODE PROVES.  A model
may say that a phrase is a term; every occurrence of it in the index is
found here, in the actual text, by code.  This module holds the one rule
the whole system uses to ask whether a phrase is in a text, so the term
index, the judge and the reader cannot disagree about what "occurs" means.

Four things are kept apart on purpose:

  the boilerplate  the phrases a figure is laid out in, never concepts
  the clean text    the text without the furniture, with the headings and
                    the order of the paragraphs left standing
  the sentences     the text as a reader would say it, and the topic of
                    each of its paragraphs
  the occurrence    the question "is this phrase in this text", asked one
                    way, for the whole corpus

Every function here is pure: the same text gives the same answer on every
run, and nothing is written, printed or asked of the network.
"""
from __future__ import annotations

import re
import unicodedata

# the phrases a figure is laid out in: the words of the page around the
# picture, and never the concepts of the book
FIGURE_BOILERPLATE: frozenset[str] = frozenset((
    "above",
    "adapted from",
    "arrow point",
    "arrow pointing",
    "arrow points",
    "arrows",
    "audio narration",
    "below",
    "bottom left",
    "bottom right",
    "caption",
    "center",
    "centre",
    "continued",
    "courtesy of",
    "diagram",
    "figure",
    "graph",
    "illustration",
    "image",
    "left",
    "overleaf",
    "page",
    "photo",
    "photograph",
    "plate",
    "right",
    "see also",
    "source",
    "table",
    "top left",
    "top right",
))

# the dashes a printer or a PDF writer leaves inside a compound; they are
# spaces for the comparison, so "Duty-of-Care" is the phrase "duty of care"
DASH_RE = re.compile("[\u002d\u2010\u2011\u2012\u2013\u2014\u2015\u2212]")

# the headings that open the apparatus at the end of a book
REFERENCE_HEADINGS = frozenset((
    "references",
    "bibliography",
    "works cited",
    "further reading",
    "notes",
))

# a citation in brackets, and a year with the letter that may follow it
CITATION_PAREN = re.compile(r"\(([^()]*)\)")
YEAR_RE = re.compile(r"(?:1[5-9]\d\d|20\d\d)[a-z]?")
BARE_YEAR_RE = re.compile(r"^\s*(?:1[5-9]\d\d|20\d\d)[a-z]?\s*$")

# "et al." with the comma that may follow it
ET_AL_RE = re.compile(r"\bet\s+al\.[,\s]*", re.IGNORECASE)

# the marks that end a sentence
TERMINATOR_RE = re.compile(r"[.!?]")

# a markdown heading: the hashes, a space, and the rest of the line
HEADING_RE = re.compile(r"^(#+)[ \t]+(.*)$")


def _boilerplate_pattern():
    """The one pattern that finds the boilerplate, the longest phrase first."""
    parts = []
    for phrase in sorted(FIGURE_BOILERPLATE, key=lambda item: (-len(item), item)):
        words = [re.escape(word) for word in phrase.split()]
        parts.append(r"(?<![A-Za-z0-9])" + r"[ \t]+".join(words) + r"(?![A-Za-z0-9])")
    return re.compile("|".join(parts), re.IGNORECASE)


BOILERPLATE_RE = _boilerplate_pattern()

# a hyphen at the end of a line: the word continues on the next one
LINE_BREAK_HYPHEN = re.compile(r"-[ \t]*\n[ \t]*")


def normalise(text: str | None) -> str:
    """The form a phrase is compared by: folded, one space between words.

    NFKC first, so the odd letters a PDF leaves behind become the letters
    they mean; then casefold, so the comparison does not care about the
    case; then every dash becomes a space, so "Duty-of-Care" is the phrase
    "duty of care".  Nothing at all is the empty string.
    """
    text = unicodedata.normalize("NFKC", text or "")
    text = text.casefold()
    # a word broken across two lines is one word: "work-\ning" is "working"
    text = LINE_BREAK_HYPHEN.sub("", text)
    text = DASH_RE.sub(" ", text)
    return re.sub(r"\s+", " ", text).strip()


# a word: letters and digits, the marks that hang off them, and the
# possessive that follows
WORD = re.compile(r"(?:[^\W_]|[\u0300-\u036f])+(?:['\u2019][sS])?")
POSSESSIVE = re.compile(r"['\u2019][sS]$")


def tokenise_spans(text):
    """The words of a text, with the possessives folded into their words.

    A word is the word the text means: "Alzheimer's" is "alzheimer",
    and the span covers the possessive, so the gap between two words of a
    term never holds one.  The words are normalised, so a letter the
    book writes with a combining mark is the letter the canonical has.
    """
    out = []
    for match in WORD.finditer(text or ""):
        word = unicodedata.normalize("NFKC",
                                  POSSESSIVE.sub("", match.group(0)))
        out.append((word.casefold(), match.start(), match.end()))
    return out


def words_of(text):
    """The words of a phrase, the way the scan reads them."""
    return [word for word, _start, _end in tokenise_spans(text)]


def tokenise(text: str | None) -> list[str]:
    """The words of a phrase: the runs of letters and digits in it."""
    return re.findall(r"[a-z0-9]+", normalise(text))


def occurs(haystack: str | None, phrase: str | None) -> bool:
    """Is this phrase in this text?  The one answer the whole system uses.

    The tokens of the phrase must stand together, in their own order,
    inside the tokens of the text.  An empty phrase is in no text at all.
    """
    want = tokenise(phrase)
    if not want:
        return False
    got = tokenise(haystack)
    length = len(want)
    if length > len(got):
        return False
    first = want[0]
    for start in range(len(got)):
        if got[start] == first and got[start:start + length] == want:
            return True
    return False


def clean(text: str | None) -> str:
    """The text without the furniture, the citations and the apparatus.

    The case and the line structure are kept: the headings stay headings
    and the paragraphs stay in their order, because a model reads this
    text and has to find the places the code found.

    Three things are taken out:

      the apparatus   a trailing references section, and all that follows it
      the citations   "et al.", "(London: Routledge, 1998)", "(2019)"
      the boilerplate the phrases of FIGURE_BOILERPLATE, wherever they stand

    The assumption: the last line that is exactly one of the reference
    headings opens the apparatus, so everything from that line to the end
    of the text goes with it.  A "Notes" line in the middle of a book
    therefore takes the rest of the book with it.
    """
    text = text or ""
    text = _drop_references(text)
    text = _drop_citations(text)
    text = _drop_boilerplate(text)
    return _tidy(text)


def sentences(text: str | None) -> list[str]:
    """The sentences of a text, in order.

    A sentence ends at a full stop, a question mark or an exclamation mark
    that is followed by white space or by the end of the text.  A piece of
    text with no terminator at all is one sentence, because a fragment is
    still a sentence to a reader.
    """
    parts = re.split(r"(?<=[.!?])\s+", text or "")
    return [part.strip() for part in parts if part.strip()]


def topic_sentences(text: str | None) -> list[str]:
    """The first sentence of every paragraph, in order.

    A paragraph is a run of lines with a blank line between it and the
    next.  Its first sentence is its topic; when the paragraph has no
    terminator at all, its first line stands in for it, cut at 300
    characters.
    """
    out = []
    for block in re.split(r"\n[ \t\r]*\n", text or ""):
        block = block.strip()
        if not block:
            continue
        if TERMINATOR_RE.search(block):
            first = sentences(block)[0]
        else:
            first = block.split("\n")[0].strip()[:300]
        if first:
            out.append(first)
    return out


def headings(text: str | None) -> list[dict]:
    """The markdown headings of a text, in order.

    The level is the number of the hashes; the text is the rest of the
    line, without the hashes and without its trailing spaces.
    """
    out = []
    for line in (text or "").split("\n"):
        match = HEADING_RE.match(line)
        if match:
            out.append({"level": len(match.group(1)), "text": match.group(2).strip()})
    return out


def _drop_references(text):
    """The text without the trailing references section."""
    lines = text.split("\n")
    cut = None
    for index, line in enumerate(lines):
        label = line.strip().lstrip("#").strip()
        if label.rstrip(":").strip().lower() in REFERENCE_HEADINGS:
            cut = index
    if cut is None:
        return text
    return "\n".join(lines[:cut])


def _drop_citations(text):
    """The text without the citations in brackets and without "et al."."""
    text = CITATION_PAREN.sub(_citation_removed, text)
    return ET_AL_RE.sub(" ", text)


def _citation_removed(match):
    """One bracket of text: gone when it holds a citation, kept when not."""
    inner = match.group(1)
    if BARE_YEAR_RE.match(inner):
        return " "
    if YEAR_RE.search(inner) and ("," in inner or ":" in inner):
        return " "
    return match.group(0)


def _drop_boilerplate(text):
    """The text without the phrases a figure is laid out in."""
    return BOILERPLATE_RE.sub(" ", text)


def _tidy(text):
    """The white space that is left behind, tidied; the lines kept."""
    lines = []
    for line in text.split("\n"):
        line = re.sub(r"[ \t]+", " ", line)
        line = re.sub(r"^([ \t]*)([:;,])[ \t]+", r"\1", line)
        line = re.sub(r"^([ \t]*)([:;,])[ \t]*$", r"\1", line)
        line = re.sub(r"[ \t]+([,.;:!?)\]])", r"\1", line)
        line = re.sub(r"([(\[])[ \t]+", r"\1", line)
        lines.append(line.strip())
    return "\n".join(lines)
