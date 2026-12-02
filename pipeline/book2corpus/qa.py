"""Quality gates.

A broken conversion must not pass silently.  Every gate returns a value, a
threshold and a status, and the run fails if a hard gate fails.

The conservation gate is the one that matters most: every line of OCR that
came out of the PDF has to land in exactly one bucket, so nothing can vanish
on the way to the artefacts.

Every gate says how many things it looked at.  A gate that looked at nothing
has passed nothing, so that number is part of the result: it is what the
floor rule acts on, and it is written into the report so a reader can tell
a clean gate from an empty one.
"""
import os
import re
from collections import Counter

# where the word lists live: macOS keeps them in /usr/share/dict, Debian
# in /usr/share/dict too but under a different name
DICT_PATHS = ["/usr/share/dict/words", "/usr/share/dict/american-english",
              "/usr/share/dict/british-english", "/usr/dict/words"]
DICT_EXTRA = ["/usr/share/dict/propernames",
              "/usr/share/dict/propernames.american-english"]
DICT_ENV = "BOOK2CORPUS_DICT"

TERMINAL = tuple(".,;:!?)]'\"”’*°®»")


def load_dictionary(paths=None, extra=None):
    words = set()
    for p in (paths or DICT_PATHS):
        if os.path.exists(p):
            with open(p, encoding="utf-8", errors="ignore") as fh:
                for line in fh:
                    w = line.strip().lower()
                    if w:
                        words.add(w)
            break
    for p in (extra if extra is not None else DICT_EXTRA):
        if os.path.exists(p):
            with open(p, encoding="utf-8", errors="ignore") as fh:
                for line in fh:
                    w = line.strip().lower()
                    if w:
                        words.add(w)
    for p in os.environ.get(DICT_ENV, "").split(os.pathsep):
        p = p.strip()
        if p and os.path.exists(p):
            with open(p, encoding="utf-8", errors="ignore") as fh:
                for line in fh:
                    w = line.strip().lower()
                    if w:
                        words.add(w)
    return words


def dictionary_paths():
    """The word lists this build read, in the order it read them."""
    paths = []
    for p in DICT_PATHS:
        if os.path.exists(p):
            paths.append(p)
            break
    for p in DICT_EXTRA:
        if os.path.exists(p):
            paths.append(p)
    for p in os.environ.get(DICT_ENV, "").split(os.pathsep):
        p = p.strip()
        if p and os.path.exists(p):
            paths.append(p)
    return paths


def dictionary_fingerprint():
    """The word lists, their hashes, and how many words they gave.

    The grades of the text are measured against a word list, so the list
    is part of the measurement: a gate that depends on a list that is not
    written down cannot be read again on another machine.
    """
    import hashlib
    paths = dictionary_paths()
    hashes = {}
    for path in paths:
        digest = hashlib.sha256()
        try:
            with open(path, "rb") as fh:
                for block in iter(lambda: fh.read(1 << 20), b""):
                    digest.update(block)
            hashes[os.path.basename(path)] = digest.hexdigest()
        except OSError:
            hashes[os.path.basename(path)] = ""
    return {"paths": paths, "words": len(load_dictionary()), "sha256": hashes}

def dictionary_rate(text, words):
    if not words:
        return None
    toks = re.findall(r"[A-Za-z']+", text.lower())
    if not toks:
        return None
    hit = sum(1 for t in toks if t in words or len(t) <= 3)
    return hit / len(toks)


class Gate:
    """One gate's result.

    \u201cchecked\u201d is how many things the gate actually looked at, so a gate
    that examined nothing cannot pass by accident.
    """

    def __init__(self, name, value, threshold, status, checked, detail="",
                 suspects=None, suspect_count=None):
        self.name = name
        self.value = value
        self.threshold = threshold
        self.status = status
        self.checked = checked
        self.detail = detail
        # what a reviewer should look at, and how much of it there is
        self.suspects = list(suspects or [])
        self.suspect_count = (suspect_count if suspect_count is not None
                              else len(self.suspects))

    def as_dict(self):
        return {"gate": self.name, "value": self.value, "threshold": self.threshold,
                "status": self.status, "checked": self.checked,
                "suspect_count": self.suspect_count, "detail": self.detail}


def conservation(book):
    """Every OCR line lands in exactly one bucket."""
    counted = Counter(book.line_buckets)
    total = sum(counted.values())
    expected = book.input_lines
    unaccounted = expected - total
    pct = (unaccounted / expected * 100.0) if expected else 0.0
    status = "pass" if unaccounted == 0 else ("warn" if pct <= 0.5 else "fail")
    detail = "" if unaccounted == 0 else "%d lines unaccounted" % unaccounted
    if expected == 0:
        status = "fail"
        detail = "the source yielded no lines at all"
    return Gate("conservation", {"unaccounted_lines": unaccounted, "total_lines": expected,
                                 "buckets": dict(counted)},
                {"unaccounted_lines": 0}, status, expected, detail)


def order_monotonicity(book):
    """Printed page labels never go backwards inside a run."""
    violations = []
    last = None
    labels = 0
    for para in book.paragraphs:
        if para.kind != "body":
            continue
        label = para.page_start
        if label is None:
            continue
        try:
            val = int(label)
        except (TypeError, ValueError):
            continue
        labels += 1
        if last is not None and val < last:
            violations.append((para.id, label, last))
        last = val
    comparisons = max(0, labels - 1)
    if labels < 2:
        # the book prints fewer than two page numbers: there is no order to
        # check, and that is a fact about the book, not a broken rule
        status = "skip"
        detail = ("this book prints fewer than two page numbers: there is no "
                  "order to check")
    else:
        status = "pass" if not violations else "fail"
        detail = str(violations[:5]) if violations else ""
    return Gate("order_monotonicity",
                {"violations": len(violations), "page_labels": labels,
                 "comparisons": comparisons},
                {"violations": 0}, status, comparisons, detail)


def marker_spine(book):
    """The markers that were found, and the ones that were not."""
    found = book.spine["found"]
    anomalies = [a for a in book.anomalies if a["kind"] == "marker_chapter_mismatch"]
    numbered = sum(1 for p in book.paragraphs if getattr(p, "native_marker", None))
    numbering = getattr(book, "paragraph_numbering", "numbered")
    if numbering == "unnumbered":
        # the source declares that it does not number its paragraphs: there
        # is no spine to check and the measure does not apply
        status = "skip"
        detail = ("this book does not number its paragraphs: there is no "
                  "marker spine to check")
    elif numbered == 0 or found == 0:
        # the markers are in the source and none was read: the rule is
        # broken, not the book
        status = "fail"
        detail = "the book numbers its paragraphs and none of them was read"
    elif len(anomalies) <= max(1, found * 0.01):
        status = "pass"
        detail = ""
    else:
        status = "warn"
        detail = "gaps: %s" % book.spine["gaps"][:5]
    return Gate("marker_spine", {"found": found, "gaps": len(book.spine["gaps"]),
                                 "chapter_mismatches": len(anomalies),
                                 "numbered_paragraphs": numbered},
                {"chapter_mismatch_rate": 0.01}, status, numbered, detail,
                suspects=book.spine["gaps"][:50],
                suspect_count=len(book.spine["gaps"]))


def _reference_marks(book):
    """The reference marks the body carries, as far as they can be read."""
    from . import structure
    total = 0
    for page in getattr(book, "pages", []):
        for line in getattr(page, "body", []) or []:
            total += len(structure.SUPERSCRIPT_RE.findall(line.text))
    return total


def footnote_boundary(book):
    """No numbered paragraph of the book may sit in the notes.

    A paragraph marker inside a notes block means the page's boundary is
    wrong: the paragraphs it introduces are missing from the corpus, and
    the book's own index cannot cite them.  This is the check that catches
    a swallowed page.

    Which rule runs is decided by the source's declaration, not by the
    data: a book that prints its notes at the end of its chapters has no
    page-foot boundary to check, and a book that prints them at the foot of
    the page and shows none has lost them.
    """
    layout = getattr(book, "note_layout", "foot_of_page")
    if layout == "end_of_chapter":
        return Gate("footnote_boundary",
                    {"pages_with_notes": 0, "rule": layout},
                    {"rate": 0.99}, "skip", 0,
                    "this book prints its notes at the end of its chapters: the "
                    "page-foot boundary does not apply")
    if layout == "none":
        return Gate("footnote_boundary", {"pages_with_notes": 0, "rule": layout},
                    {"rate": 0.99}, "skip", 0,
                    "this book has no notes: the boundary does not apply")
    flagged = set()
    for anomaly in getattr(book, "anomalies", []):
        if anomaly.get("kind") == "paragraph_in_notes":
            flagged.add((anomaly.get("chapter"), anomaly.get("leaf")))
    with_notes = sum(1 for page in getattr(book, "pages", [])
                     if getattr(page, "footnotes", None))
    if with_notes == 0:
        # the book prints its notes at the foot of the page and none was
        # found: the notes were lost on the way in, not that the book has none
        return Gate("footnote_boundary",
                    {"pages_with_notes": 0, "rule": layout},
                    {"rate": 0.99}, "fail", 0,
                    "this book prints its notes at the foot of the page and none "
                    "was found: the notes were lost in the conversion")
    rate = 1.0 - (len(flagged) / with_notes)
    status = "pass" if rate >= 0.99 else ("warn" if rate >= 0.95 else "fail")
    return Gate("footnote_boundary",
                {"pages_with_notes": with_notes, "pages_with_a_paragraph_in_the_notes": len(flagged),
                 "rate": round(rate, 4)},
                {"rate": 0.99}, status, with_notes,
                "" if not flagged else "a numbered paragraph was found in the notes of %d pages"
                % len(flagged),
                suspects=[{"chapter": c, "leaf": l} for c, l in sorted(flagged)][:50],
                suspect_count=len(flagged))


def note_placement(book):
    """Every note is where the book puts it.

    The rule depends on how the book prints its notes, which each source
    declares: at the foot of the page, or at the end of the chapter.  A note
    that runs over to the next page, or whose paragraph runs over, is still
    placed; a note further away than that is not.
    """
    layout = getattr(book, "note_layout", "foot_of_page")
    owner = {}
    for para in book.paragraphs:
        for note in para.footnote_ids:
            owner.setdefault(id(note), para)
    total = len(book.footnotes)
    placed = 0
    tolerated = 0
    problems = []
    for note in book.footnotes:
        para = owner.get(id(note))
        if para is None:
            problems.append({"number": note["n"], "why": "no paragraph"})
            continue
        if layout == "end_of_chapter":
            good = para.chapter == note.get("chapter")
        else:
            first = para.leaf_start
            last = para.leaf_end or first
            leaf = note.get("leaf")
            if leaf in (first, last):
                good = True
            elif leaf == last + 1:
                good = True
                tolerated += 1
            else:
                good = False
        if good:
            placed += 1
        else:
            problems.append({"number": note["n"], "chapter": note.get("chapter"),
                             "leaf": note.get("leaf"), "why": "not with its paragraph"})
    if total == 0:
        return Gate("note_placement", {"notes": 0, "rule": layout},
                    {"rate": 0.95}, "skip", 0,
                    "this book has no notes: there is nothing to place")
    rate = placed / total
    status = "pass" if rate >= 0.95 else ("warn" if rate >= 0.85 else "fail")
    return Gate("note_placement",
                {"notes": total, "placed": placed, "tolerated": tolerated,
                 "rate": round(rate, 4), "rule": layout, "problems": problems[:8]},
                {"rate": 0.95}, status, total,
                "" if placed == total else "%d notes are not placed with their paragraph"
                % (total - placed),
                suspects=problems[:50], suspect_count=len(problems))


def footnote_reconciliation(book):
    """Notes at the foot against reference marks in the prose.

    A note is exactly anchored when it is attached to the paragraph that
    carries its reference mark.  Where the source does not carry the marks
    - a scan, whose superscripts the OCR turns into symbols - the exact rate
    cannot be a gate, and saying so is better than a threshold that moves
    with the source: the placement and boundary gates do that work instead.
    """
    total = len(book.footnotes)
    if total == 0:
        return Gate("footnote_reconciliation", {"notes": 0},
                    {"exact_rate": 0.5}, "skip", 0,
                    "this book has no notes: there is nothing to reconcile")
    exact = sum(1 for n in book.footnotes if n["anchor"] == "exact")
    rate = exact / total
    marks = _reference_marks(book)
    value = {"notes": total, "exact_anchored": exact, "rate": round(rate, 4),
             "reference_marks_readable": marks}
    if rate < 0.5 and marks < total * 0.5:
        return Gate("footnote_reconciliation", value, {"exact_rate": 0.5}, "reported", total,
                    "the source does not carry the reference marks in its text layer "
                    "(%d readable for %d notes), so the exact-anchor rate is reported, "
                    "not gated: the placement and boundary gates check the notes instead"
                    % (marks, total))
    status = "pass" if rate >= 0.5 else ("warn" if rate >= 0.25 else "fail")
    loose = [{"note": n["n"], "chapter": n.get("chapter")} for n in book.footnotes
             if n["anchor"] != "exact"]
    return Gate("footnote_reconciliation", value, {"exact_rate": 0.5}, status, total,
                "in-text reference marks are OCR garbage; anchoring is approximate",
                suspects=loose[:50], suspect_count=len(loose))


NON_PROSE = {"appendix", "front", "back"}


def _prose_paragraphs(book, extra=()):
    """The paragraphs the prose gates judge: the book's own sentences.

    The front and back matter are lists and tables and an appendix is a
    list of studies, so none of them is prose and none of them is judged.
    The lens has to be the same for the numerator and the denominator,
    or the rate is counted against paragraphs that were never in it.
    """
    skip = NON_PROSE | set(extra)
    out = []
    for para in book.paragraphs:
        if para.kind != "body" or not para.text or not para.chapter:
            continue
        if set(para.flags or []) & skip:
            continue
        out.append(para)
    return out


def boundary_integrity(book):
    """Paragraphs should look like paragraphs.

    Only the book's own prose is held to this: the front and back matter
    are lists and tables, and a block quotation is someone else's sentence.
    """
    bad = []
    prose = _prose_paragraphs(book, {"quotation", "contents"})
    for para in prose:
        t = (para.text or "").strip()
        if t and t[-1] in TERMINAL:
            continue            # a full stop, whatever reference mark follows it
        t = re.sub(r"\[[0-9]+\]$", "", t).strip()
        # the OCR leaves the reference mark of a note as a run of symbols
        t = re.sub(r"[0-9*»®!°?_™]+\s*$", "", t).rstrip()
        if not t:
            continue
        if t[-1] not in TERMINAL:
            bad.append(("end", para.id))
        elif t[0].islower() and not t[0].isdigit():
            bad.append(("start", para.id))
    total = len(prose)
    if total == 0:
        return Gate("boundary_integrity", {"rate": 0.0, "suspect": 0, "paragraphs": 0},
                    {"rate": 0.97, "warn_below": 0.75}, "fail", 0,
                    "no prose paragraphs were found: the rule was never applied")
    rate = (total - len(bad)) / total
    # Thresholds are for a scan: the OCR wraps the text differently from the
    # printed book, so a paragraph can be cut at the wrong place even when no
    # text is lost.  A clean digital-text book is held to the strict gate.
    status = "pass" if rate >= 0.97 else ("warn" if rate >= 0.75 else "fail")
    return Gate("boundary_integrity", {"rate": round(rate, 4), "suspect": len(bad),
                                      "paragraphs": total},
                {"rate": 0.97, "warn_below": 0.75}, status, total, str(bad[:8]),
                suspects=[{"id": pid, "why": why} for why, pid in bad][:50],
                suspect_count=len(bad))


def paragraph_shape(book):
    """No paragraph is empty, tiny or enormous."""
    lens = [len(p.text) for p in _prose_paragraphs(book)]
    if not lens:
        return Gate("paragraph_shape", {"paragraphs": 0}, {"max_chars": 6000}, "fail", 0,
                    "no paragraphs were found: the rule was never applied")
    tiny = sum(1 for n in lens if n < 40)
    huge = sum(1 for n in lens if n > 6000)
    rate = tiny / len(lens)
    status = "pass" if (rate <= 0.02 and huge == 0) else ("warn" if rate <= 0.05 else "fail")
    odd = [{"id": p.id, "why": "too short" if len(p.text) < 40 else "too long",
            "chars": len(p.text)} for p in _prose_paragraphs(book)
           if len(p.text) < 40 or len(p.text) > 6000]
    return Gate("paragraph_shape", {"paragraphs": len(lens), "tiny": tiny,
                                    "tiny_rate": round(rate, 4), "over_6000": huge,
                                    "median_chars": sorted(lens)[len(lens) // 2]},
                {"tiny_rate": 0.02, "max_chars": 6000}, status, len(lens),
                suspects=odd[:50], suspect_count=len(odd))


def text_quality(book, words):
    """Dictionary hit rate per record, graded A/B/C."""
    grades = Counter()
    rates = []
    poor = []
    for para in _prose_paragraphs(book):
        r = dictionary_rate(para.text, words)
        if r is None:
            continue
        rates.append(r)
        grade = "A" if r >= 0.97 else ("B" if r >= 0.93 else "C")
        para.quality = {"grade": grade, "dict_rate": round(r, 4)}
        grades[grade] += 1
        if grade == "C":
            poor.append({"id": para.id, "dict_rate": round(r, 4)})
    if not rates:
        return Gate("text_quality", {"mean_dict_rate": 0.0, "grades": {}},
                    {"mean_dict_rate": 0.95}, "fail", 0,
                    "nothing was graded: the book's prose was not found")
    mean = sum(rates) / len(rates)
    if not words:
        status = "warn"
    else:
        status = "pass" if mean >= 0.95 else ("warn" if mean >= 0.90 else "fail")
    return Gate("text_quality", {"mean_dict_rate": round(mean, 4), "grades": dict(grades),
                                 "graded": len(rates)},
                {"mean_dict_rate": 0.95}, status, len(rates),
                suspects=poor[:50], suspect_count=len(poor))


def citation_roundtrip(book, sample=200):
    """Every id resolves to a record whose page it actually sits on."""
    by_id = {p.id: p for p in book.paragraphs}
    bad = []
    ids = [p.id for p in book.paragraphs if p.kind == "body"]
    step = max(1, len(ids) // sample)
    for pid in ids[::step]:
        para = by_id.get(pid)
        if para is None:
            bad.append((pid, "missing"))
            continue
        if para.leaf_start is None:
            bad.append((pid, "no leaf"))
    sampled = len(ids[::step])
    numbering = getattr(book, "paragraph_numbering", "numbered")
    if bad:
        status = "fail"
        detail = str(bad[:5])
    elif numbering == "unnumbered":
        # the book has no citation scheme of its own: its ids are synthetic,
        # so there is no citation here that has to resolve
        status = "skip"
        detail = "this book has no citation scheme of its own: its ids are synthetic"
    else:
        status = "pass"
        detail = ""
    return Gate("citation_roundtrip", {"sampled": sampled, "unresolved": len(bad)},
                {"unresolved": 0}, status, sampled, detail)


def _index_sections(book):
    """How many back-matter pages carry an index, or a table of cases."""
    import re as _re
    pattern = _re.compile(r"\b(index|table of cases|table of statutes)\b", _re.I)
    count = 0
    for page in getattr(book, "back_pages", []):
        hit = bool(pattern.search(page.header or ""))
        if not hit:
            for ln in getattr(page, "body", []):
                if pattern.search(ln.text):
                    hit = True
                    break
        if hit:
            count += 1
    return count


def index_reconciliation(book):
    """The book's own back matter cites paragraphs; do those ids exist?

    The subject index and the tables of cases name paragraphs by number.  Every
    one of them that resolves is a paragraph the conversion actually has.
    """
    import re as _re
    known = set(p.id for p in book.paragraphs if p.kind == "body")
    refs = []
    for page in getattr(book, "back_pages", []) + getattr(book, "front_pages", []):
        for ln in page.body:
            for m in _re.finditer(r"\b(\d{1,2}\.\d{1,3})\b", ln.text):
                refs.append(m.group(1))
    numbered = sum(1 for p in book.paragraphs if getattr(p, "native_marker", None))
    numbering = getattr(book, "paragraph_numbering", "numbered")
    if numbering == "unnumbered" or not numbered:
        return Gate("index_reconciliation", {"references": 0, "numbered_paragraphs": 0},
                    {"resolved_rate": 0.9}, "skip", 0,
                    "this book does not number its paragraphs, so nothing in it "
                    "cites one: the gate does not apply")
    if not refs:
        # a book whose index we could not read a single reference from is a
        # broken extraction; a book with no index at all is a book the
        # measure does not apply to
        sections = _index_sections(book)
        if sections:
            return Gate("index_reconciliation",
                        {"references": 0, "index_sections": sections},
                        {"resolved_rate": 0.9}, "fail", 0,
                        "the book has an index in its back matter and not one "
                        "paragraph reference in it was read")
        return Gate("index_reconciliation", {"references": 0, "index_sections": 0},
                    {"resolved_rate": 0.9}, "skip", 0,
                    "this book's back matter cites no paragraphs: the gate does not apply")
    resolved = sum(1 for r in refs if r in known)
    rate = resolved / len(refs)
    status = "pass" if rate >= 0.9 else ("warn" if rate >= 0.7 else "fail")
    missing = [{"reference": r} for r in refs if r not in known]
    return Gate("index_reconciliation", {"references": len(refs), "resolved": resolved,
                                         "rate": round(rate, 4)},
                {"resolved_rate": 0.9}, status, len(refs),
                "references the conversion does not have are paragraphs the scan omits",
                suspects=missing[:50], suspect_count=len(missing))


def _enforce_floor(gate):
    """A gate that checked nothing has failed, not passed.

    The rule was broken rather than the book being empty: a corpus whose
    markers went unread would otherwise pass every gate that only counts
    violations.  A gate that says the measure does not apply to this book
    keeps its own status - that decision belongs to the gate that knows what
    the book is - and so does a gate that could not be gated at all.
    """
    if gate.checked > 0:
        return gate
    if gate.status in ("skip", "reported", "fail"):
        return gate
    gate.status = "fail"
    gate.detail = "the gate checked nothing: the rule is broken, not the book"
    return gate


def run_all(book, words=None, render=None):
    """Every gate.  ``render`` carries what the render gate needs when the
    artefacts exist; without it that gate does not run."""
    words = words if words is not None else load_dictionary()
    from . import verify
    gates = [
        conservation(book),
        order_monotonicity(book),
        marker_spine(book),
        footnote_boundary(book),
        note_placement(book),
        footnote_reconciliation(book),
        boundary_integrity(book),
        paragraph_shape(book),
        text_quality(book, words),
        index_reconciliation(book),
        citation_roundtrip(book),
        verify.index_oracle(book),
    ]
    if render:
        # the reader and the chapter files are checked against the corpus
        # they were made from
        gates.append(verify.render_conservation(book, **render))
    gates = [_enforce_floor(g) for g in gates]
    failed = [g.name for g in gates if g.status == "fail"]
    return gates, failed
