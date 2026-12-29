"""Two mini-books, small enough to read, that exercise both paths.

The scan fixture is a page layer in the schema the scan adapter reads: a
running head, justified body lines, numbered paragraphs, notes at the foot of
the page and a folio.  The digital fixture is the page layer the born-digital
adapter produces: real fonts, real indents, a display title, notes at the
end of the chapter and the reference marks the prose carries.

They are built here rather than kept as data, so that the rules they
exercise are visible next to the book they are meant to test.
"""
from book2corpus.ir import Line, Page

BODY = ("This is a paragraph of the mini book, written to be long enough to "
        "look like prose and to end with a full stop.")


def _line(text, x0, y0, x1, size=10.0, font="", marks=None):
    return Line(text=text, x0=x0, y0=y0, x1=x1, y1=y0 + size,
                size=size, font=font, marks=list(marks or []))


def mini_scan_pages():
    """A scanned book: numbered paragraphs, notes at the foot of the page."""
    pages = []
    plan = [
        (1, ["Chapter 1", "The Mini Book",
             "[1.01] %s" % BODY,
             "[1.02] A second paragraph of the mini book, which also runs on "
             "for a little while."],
         ["1 The first note of the mini book."]),
        (2, ["[1.03] A third paragraph of the mini book, on the second page of "
             "the chapter."],
         ["2 The second note of the mini book."]),
        (3, ["Chapter 2", "The Second Chapter",
             "[2.01] The first paragraph of the second chapter of the mini "
             "book, which is long enough to look like prose."],
         ["1 The first note of the second chapter."]),
        (4, ["Index", "The first paragraph, 1.1"], []),
    ]
    for leaf, (folio, body, notes) in enumerate(plan):
        lines = [_line("The Mini Book", 50, 10, 150, size=14.0)]
        y = 60.0
        for text in body:
            wide = text.startswith("[")
            lines.append(_line(text, 50, y, 390 if wide else 200))
            y += 16.0
        for text in notes:
            lines.append(_line(text, 50, 500, 300, size=9.0))
        lines.append(_line(str(folio), 350, 560, 360, size=9.0))
        pages.append(Page(pdf_page=leaf + 1, leaf=leaf, printed_page=str(folio),
                           height=600.0, width=400.0, lines=lines))
    return pages


def mini_digital_pages():
    """A born-digital book: paragraphs by indent, notes at the chapter's end."""
    pages = []
    lines = [
        _line("Chapter 1", 100, 60, 200, size=20.0, font="Palatino"),
        _line("The Mini Book", 100, 90, 300, size=18.0, font="Palatino"),
        _line("The first section", 72, 130, 200, size=11.0, font="Palatino-Bold"),
        _line("The first paragraph of the mini book, written to be long enough "
              "to look like prose and to end with a full stop.", 90, 150, 330,
              marks=[1]),
        _line("and it continues on a second line, as a paragraph does.", 72, 164, 330),
        _line("The second paragraph of the mini book, which also runs on for "
              "a little while.", 90, 178, 330, marks=[2]),
        _line("and it too continues, because the printer set it that way.",
              72, 192, 330),
        _line("NOTES", 72, 220, 120, size=11.0, font="Palatino-Bold"),
        _line("1. The first note of the mini book.", 72, 240, 300, size=9.5),
        _line("2. The second note of the mini book.", 72, 254, 300, size=9.5),
    ]
    pages.append(Page(pdf_page=1, leaf=0, printed_page="1", height=700.0,
                       width=420.0, lines=lines))
    return pages


def mini_scan_pages_jsonl(path):
    """The same mini-book in the schema the scan adapter reads.

    This is what lets the whole build be exercised without a PDF and
    without a book: the adapter reads a JSON layer of pages and lines.
    """
    import json
    with open(path, "w", encoding="utf-8") as fh:
        for page in mini_scan_pages():
            rec = {"pdf_page": page.pdf_page, "printed_page": page.printed_page,
                   "header": page.header,
                   "page_height": page.height, "page_width": page.width,
                   "lines": [{"text": ln.text, "x0": ln.x0, "x1": ln.x1,
                              "y0": ln.y0, "y1": ln.y1, "size": ln.size}
                             for ln in page.lines]}
            fh.write(json.dumps(rec, ensure_ascii=False) + chr(10))
    return path
