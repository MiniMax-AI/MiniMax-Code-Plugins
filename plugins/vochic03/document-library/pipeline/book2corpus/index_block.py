#!/usr/bin/env python3
"""book2corpus/index_block.py - the little block of cross-references.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index (briefs 12 and 13).

A reader has to stand on its own: it cannot ask the corpus a question at
read time.  So the build answers the question in advance and writes the
answer into the reader, and this module says what that answer looks like.

The ruling is that the reader shows ONE thing: a back-of-book index of the
book's own terms, and under each term one line saying which other books
use the same term.  The counts, the five-places-per-book lists and the
whole slice are build data, not study aids, so they do not go in the page:
they go in <book>.index.json beside it.

So the block embedded in the HTML is small and holds only what is shown:
the term, the anchors of its first few occurrences in this book, and at
most three other books, each with its title, the chapter where the term
first appears there, and the link to that reader.
"""
import json
from html import escape

BLOCK_VERSION = 1

# the anchors of the occurrences of one term
MAX_ANCHORS = 5

# the other books under one term
MAX_ALSO = 3


def build(slice_rows, title_of=None, link_to=None, max_also=MAX_ALSO):
    """The block, from the slice of one book.

    title_of(book) gives the title of another book; link_to(book, anchor)
    gives the relative link to the place in that book where the term is.
    """
    out = []
    for row in slice_rows:
        also = []
        for other in row.get("also") or []:
            book = other.get("book")
            anchor = other.get("anchor") or ""
            also.append([other.get("title") or book,
                         other.get("chapter") or "",
                         link_to(book, anchor) if link_to else ""])
            if len(also) >= max_also:
                break
        out.append({
            "l": row.get("label") or "",
            "a": list(row.get("anchors") or [])[:MAX_ANCHORS],
            "x": also,
        })
    out.sort(key=lambda item: item["l"])
    return {"v": BLOCK_VERSION, "terms": out}


def render(payload):
    """The index section, as the reader shows it.

    The reader shows one thing: the book's own terms, and under each term
    the other books that use it in the same sense.  The counts and the
    whole slice stay in the data file; they are not study aids.
    """
    rows = (payload or {}).get("terms") or []
    if not rows:
        return ""
    out = ['<section class="bookindex" id="bookindex">',
           '<div class="pagehead"><span class="runhead">Index</span></div>',
           '<div class="pagebody">',
           '<p class="indexnote">The terms of this book, and the other books '
           'in the corpus that use the same term in the same sense. Every term '
           'here was named by a reader of this book and checked against its '
           'own text.</p>',
           '<dl class="indexlist">']
    for index, row in enumerate(rows, 1):
        anchors = row.get("a") or []
        places = ""
        if anchors:
            links = []
            for number, anchor in enumerate(anchors, 1):
                links.append('<a href="#%s" title="place %d">%d</a>'
                             % (escape(anchor), number, number))
            places = ' <span class="ixocc">(%s)</span>' % " ".join(links)
        out.append('<dt id="ix-%d">%s%s</dt>'
                   % (index, escape(row.get("l") or ""), places))
        also = row.get("x") or []
        if also:
            items = []
            for entry in also:
                values = list(entry) + ["", "", ""]
                title, chapter, href = values[0], values[1], values[2]
                shown = escape(title)
                if href:
                    shown = '<a href="%s">%s</a>' % (escape(href), shown)
                if chapter:
                    shown += ' <span class="ixch">%s</span>' % escape(chapter)
                items.append(shown)
            out.append('<dd>Also in: %s</dd>' % "; ".join(items))
    out.append('</dl></div></section>')
    return "\n".join(out)


def to_json(payload):
    """The block as it is written into the page: one line, no spaces."""
    return json.dumps(payload, sort_keys=True, ensure_ascii=False,
                      separators=(",", ":"))


def from_json(text):
    """The block, read back."""
    if not text:
        return {"v": BLOCK_VERSION, "terms": []}
    return json.loads(text)
