"""Profile inference: what kind of book this is, and how sure we are.

A source declares how it is printed; a new book should not need a human to
declare it.  The rules below read the book itself and report the counts
they decided on, so a reader can see that the answer was inferred rather
than declared, and can check the counts.

Confidence is a label from a fixed rule, not a number: a number nothing
calibrates is decoration.  The rule's version goes into the manifest, so
an old manifest stays interpretable when the rule changes.
"""
import re

from . import structure

RULE = "profile/v1"
MIN_SAMPLES = 10
HIGH_SHARE = 0.95
NUMBERED_RUN = 20
INDEX_LINE_RE = re.compile(r"^[^0-9]{2,60}\s+\d{1,2}\.\d{1,3}")


def _reference_marks(book):
    """The reference marks the body carries, as far as they can be read."""
    total = 0
    for page in getattr(book, "pages", []):
        for line in getattr(page, "body", []) or []:
            total += len(structure.SUPERSCRIPT_RE.findall(line.text))
        for line in getattr(page, "lines", []) or []:
            total += len(getattr(line, "marks", []) or [])
    return total


def infer_note_layout(book):
    """Where the notes sit: at the foot of the page, or at the end of the chapter."""
    owner = {}
    for para in book.paragraphs:
        for note in para.footnote_ids:
            owner.setdefault(id(note), para)
    on_page = 0
    at_chapter_end = 0
    elsewhere = 0
    for note in book.footnotes:
        para = owner.get(id(note))
        if para is None:
            elsewhere += 1
            continue
        first = para.leaf_start
        last = para.leaf_end or first
        leaf = note.get("leaf")
        if leaf is not None and first <= leaf <= last + 1:
            on_page += 1
        elif note.get("chapter") == para.chapter:
            at_chapter_end += 1
        else:
            elsewhere += 1
    total = len(book.footnotes)
    evidence = {"notes": total, "on_the_paragraphs_page": on_page,
                "at_the_end_of_the_chapter": at_chapter_end, "elsewhere": elsewhere}
    if total == 0:
        if _reference_marks(book) == 0:
            return {"value": "none", "confidence": "high", "evidence": evidence}
        return {"value": None, "confidence": "insufficient", "evidence": evidence}
    if total < MIN_SAMPLES:
        return {"value": None, "confidence": "insufficient", "evidence": evidence}
    if on_page / total >= HIGH_SHARE:
        return {"value": "foot_of_page", "confidence": "high", "evidence": evidence}
    if at_chapter_end / total >= HIGH_SHARE:
        return {"value": "end_of_chapter", "confidence": "high", "evidence": evidence}
    return {"value": None, "confidence": "low", "evidence": evidence}


def infer_paragraph_numbering(book):
    """Does the book number its paragraphs?"""
    body = [p for p in book.paragraphs
            if p.kind == "body" and (p.chapter or 0) > 0]
    marked = [p for p in body if getattr(p, "native_marker", None)]
    evidence = {"body_paragraphs": len(body), "carrying_a_number": len(marked)}
    if not body:
        return {"value": None, "confidence": "insufficient", "evidence": evidence}
    if not marked:
        return {"value": "unnumbered", "confidence": "high", "evidence": evidence}
    candidates = []
    for para in marked:
        parts = str(para.native_marker).split(".")
        if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
            candidates.append({"chapter": int(parts[0]), "number": int(parts[1])})
    run = len(structure.longest_increasing_run(candidates)) if candidates else 0
    evidence["longest_numbered_run"] = run
    if run >= NUMBERED_RUN:
        return {"value": "numbered", "confidence": "high", "evidence": evidence}
    return {"value": None, "confidence": "low", "evidence": evidence}


def infer_index_presence(book):
    """Does the back matter carry an index?"""
    pages = list(getattr(book, "back_pages", []))
    lines = [ln.text for page in pages for ln in getattr(page, "body", []) or []]
    hits = sum(1 for text in lines if INDEX_LINE_RE.match(text or ""))
    evidence = {"back_matter_lines": len(lines),
                "lines_that_read_as_index_entries": hits}
    if not lines:
        return {"value": False, "confidence": "insufficient", "evidence": evidence}
    rate = hits / len(lines)
    evidence["rate"] = round(rate, 4)
    if rate >= 0.3:
        return {"value": True, "confidence": "high", "evidence": evidence}
    return {"value": False, "confidence": "low", "evidence": evidence}


def resolve(name, inferred, declared):
    """The inference and the declaration, and what the pipeline does with them.

    A strong inference that disagrees with the declaration is a failure:
    one of the two is wrong, and only a person can say which.  A weak
    inference falls back to the declaration, and says that it did.
    """
    value = inferred.get("value")
    confidence = inferred.get("confidence")
    record = {"value": value, "source": "inferred", "confidence": confidence,
              "evidence": inferred.get("evidence", {}), "declared": declared,
              "agrees_with_declared": None, "rule": RULE}
    if confidence == "high" and value is not None:
        if declared and declared != value:
            record.update({"value": None, "source": "conflict",
                           "status": "conflict",
                           "detail": "the book reads as %r and the source declares %r"
                                     % (value, declared)})
        else:
            record["source"] = "inferred" if not declared else "declared_and_inferred_agree"
            record["agrees_with_declared"] = True if declared else None
    elif declared:
        record.update({"value": declared, "source": "declared_overrode_inferred",
                       "agrees_with_declared": True})
    else:
        record.update({"value": None, "source": "unknown", "status": "unknown",
                       "detail": "the book does not say clearly enough, and no "
                                 "source declares it: declare it and build again"})
    return record


def infer_all(book, declared=None):
    """The whole profile: what each source says, and what the book says."""
    declared = declared or {}
    return {
        "note_layout": resolve("note_layout", infer_note_layout(book),
                               declared.get("note_layout")),
        "paragraph_numbering": resolve("paragraph_numbering",
                                       infer_paragraph_numbering(book),
                                       declared.get("paragraph_numbering")),
        "index_presence": resolve("index_presence", infer_index_presence(book),
                                  declared.get("index_presence")),
    }
