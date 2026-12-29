"""Self-checks: the gate machinery, checked before anything is built.

A rule that quietly stops matching leaves the corpus without its citation
scheme, and the conservation gate still passes: the text is all there, in
the wrong shape.  So the rules are checked first.

Two things are checked.  The floor rule: a gate that examined nothing has
passed nothing, so it fails - while a gate that says the measure does not
apply keeps its status.  And one deliberate corruption per gate: a book
that is right in every way, then broken in one way, and the gate that
should notice has to notice.

Every gate needs a row in the mutation table.  A gate with no row fails
this check, so a new gate cannot be added without a test that would catch
it being broken.
"""
from . import qa

RANK = {"pass": 0, "reported": 0, "skip": 0, "warn": 1, "fail": 2}

FILLER = ("The court held that an offer is a promise to do a thing, and that "
          "acceptance must be communicated to the offeror in the manner that "
          "the offer prescribed. ")


class _Line:
    def __init__(self, text):
        self.text = text


class _Page:
    def __init__(self, leaf, printed, body, footnotes):
        self.leaf = leaf
        self.printed_page = printed
        self.header = ""
        self.width = 400.0
        self.height = 600.0
        body_lines = [_Line(t) for t in body]
        foot_lines = [_Line(t) for t in footnotes]
        # every line of the page, split into the two buckets the pipeline
        # later separates them into
        self.lines = body_lines + foot_lines
        self.body = body_lines
        self.footnotes = foot_lines


class _Para:
    def __init__(self, kind, text, chapter, marker=None, leaf=0, page="1", flags=()):
        self.kind = kind
        self.text = text
        self.chapter = chapter
        self.native_marker = marker
        self.leaf_start = leaf
        self.leaf_end = leaf
        self.page_start = page
        self.page_end = page
        self.flags = list(flags)
        self.footnote_ids = []
        self.quality = {}
        self.bboxes = []
        self.id = marker or ""


def fixture_book():
    """A tiny book that passes every gate: three chapters, numbered
    paragraphs, a note at the foot of each page, and an index that cites
    one of the paragraphs."""
    pages = []
    paragraphs = []
    footnotes = []
    for index in range(3):
        chapter = index + 1
        leaf = index
        page = str(index + 1)
        body = []
        for number in (1, 2):
            marker = "%d.%d" % (chapter, number)
            body.append("%s %s**" % (marker, FILLER.strip().rstrip(".")))
            para = _Para("body", FILLER.strip(), chapter, marker, leaf, page)
            paragraphs.append(para)
        note = {"n": 1, "text": "The first note.", "anchor": "exact",
                "leaf": leaf, "printed": page, "chapter": chapter,
                "chapter_key": str(chapter), "id": "%d-fn-001" % chapter}
        paragraphs[-1].footnote_ids.append(note)
        footnotes.append(note)
        pages.append(_Page(leaf, page, body, ["1 The first note."]))
    back = _Page(9, "40", ["Offer and acceptance, 1.1"], [])
    book = qa_fake_book()
    book.pages = pages
    book.paragraphs = paragraphs
    book.footnotes = footnotes
    book.front_pages = []
    book.back_pages = [back]
    book.input_lines = sum(len(p.lines) for p in pages)
    book.line_buckets = {"body": 6, "footnote": 3}
    book.anomalies = []
    book.spine = {"found": 6, "gaps": [], "expected_by_chapter": {}}
    return book


def qa_fake_book():
    class _Book:
        note_layout = "foot_of_page"
        paragraph_numbering = "numbered"

    return _Book()


def fixture_words():
    words = set()
    for token in FILLER.lower().replace(".", " ").split():
        words.add(token.strip(","))
    return words


# -- the floor rule ----------------------------------------------------------

def floor_checks():
    failures = []
    cases = [("pass", "fail"), ("skip", "skip"), ("reported", "reported"),
             ("warn", "fail")]
    for status, want in cases:
        gate = qa.Gate("t", {}, {}, status, 0)
        qa._enforce_floor(gate)
        if gate.status != want:
            failures.append("the floor rule turned %s into %s, not %s"
                            % (status, gate.status, want))
    gate = qa.Gate("t", {}, {}, "pass", 3)
    qa._enforce_floor(gate)
    if gate.status != "pass":
        failures.append("the floor rule failed a gate that examined 3 things")
    return failures


# -- one deliberate corruption per gate --------------------------------------

def _drop_line(book):
    book.line_buckets = {"body": 5, "footnote": 3}


def _backwards_pages(book):
    # the last page label goes back to the first page: the order breaks
    book.paragraphs[-1].page_start = "1"


def _no_markers_read(book):
    book.spine = {"found": 0, "gaps": [], "expected_by_chapter": {}}


def _marker_in_the_notes(book):
    book.anomalies = [{"kind": "paragraph_in_notes", "chapter": 1, "leaf": 0}]


def _note_away_from_its_paragraph(book):
    book.footnotes[0]["leaf"] = 8


def _approximate_anchors(book):
    for note in book.footnotes:
        note["anchor"] = "approximate"


def _paragraph_without_its_full_stop(book):
    book.paragraphs[0].text = FILLER.strip()[:-1]


def _tiny_paragraph(book):
    book.paragraphs[0].text = "Too short."


def _gibberish(book):
    book.paragraphs[0].text = "zxqw vvv kkk jjff"


def _index_cites_a_missing_paragraph(book):
    book.back_pages[0].body[0].text = "Offer and acceptance, 9.99"


def _paragraph_without_a_page(book):
    book.paragraphs[0].leaf_start = None


MUTATIONS = [
    ("conservation", _drop_line),
    ("order_monotonicity", _backwards_pages),
    ("marker_spine", _no_markers_read),
    ("footnote_boundary", _marker_in_the_notes),
    ("note_placement", _note_away_from_its_paragraph),
    ("footnote_reconciliation", _approximate_anchors),
    ("boundary_integrity", _paragraph_without_its_full_stop),
    ("paragraph_shape", _tiny_paragraph),
    ("text_quality", _gibberish),
    ("index_reconciliation", _index_cites_a_missing_paragraph),
    ("citation_roundtrip", _paragraph_without_a_page),
]


def _gates_for(book):
    words = fixture_words()
    return {
        "conservation": qa.conservation(book),
        "order_monotonicity": qa.order_monotonicity(book),
        "marker_spine": qa.marker_spine(book),
        "footnote_boundary": qa.footnote_boundary(book),
        "note_placement": qa.note_placement(book),
        "footnote_reconciliation": qa.footnote_reconciliation(book),
        "boundary_integrity": qa.boundary_integrity(book),
        "paragraph_shape": qa.paragraph_shape(book),
        "text_quality": qa.text_quality(book, words),
        "index_reconciliation": qa.index_reconciliation(book),
        "citation_roundtrip": qa.citation_roundtrip(book),
    }


def mutation_checks():
    failures = []
    names = [name for name, _ in MUTATIONS]
    for gate_name in _gates_for(fixture_book()):
        if gate_name not in names:
            failures.append("the gate %s has no mutation: it could break "
                            "without anyone noticing" % gate_name)
    for gate_name, mutate in MUTATIONS:
        clean = _gates_for(fixture_book())[gate_name]
        book = fixture_book()
        mutate(book)
        broken = _gates_for(book)[gate_name]
        if RANK.get(broken.status, 0) <= RANK.get(clean.status, 0):
            failures.append("breaking the book for %s left the gate at %s "
                            "(it was %s)" % (gate_name, broken.status, clean.status))
    return failures


def run():
    """Every self-check.  Returns the list of failures; empty means all pass."""
    failures = floor_checks()
    failures.extend(mutation_checks())
    return failures
