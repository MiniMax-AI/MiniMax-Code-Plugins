"""The digitisation stamp: the copy own stamp page, taken out of the corpus.

A scan carries a page the library printed on it: who digitised the book,
who paid for the scan, and where the file is.  That page is not the book.
It says where this copy came from, and a corpus that carries it points at
where a copy can be found.

The stamp is taken out at extraction and not afterwards, so the conservation
gate still accounts for every line of the source: the lines of the stamp go
into a bucket of their own instead of vanishing.

The stamp is recognised by shape and not by position.  It opens with a line
that says who digitised the book, it goes on through the funding line and
the address of the file, and it ends at the first line that is none of
those - which is the book again.
"""
import re

# the places a copy is downloaded from
COLLECTIONS = ("Anna's Archive", "Anna\u2019s Archive", "Internet Archive",
               "Archive.org", "Z-Library", "Library Genesis", "libgen",
               "libgen.li", "z-lib", "Open Library", "HathiTrust")

DIGITISED_RE = re.compile(r"(?i)\bdigitiz?ed\s+by\b")
FUNDING_RE = re.compile(r"(?i)\bwith\s+funding\s+from\b")
FOUNDER_RE = re.compile(r"(?i)\b(foundation|endowment|trust)\b")
ITEM_RE = re.compile(r"(?i)(archive\.org|annas-?archive|z-?library|libgen"
                     r"|openlibrary|hathitrust)[^\s]*?/(details|download|stream)/")


def collection_in(text):
    """Does this line name a place a copy is downloaded from?"""
    low = (text or "").lower()
    return any(name.lower() in low for name in COLLECTIONS)


def opens_stamp(text):
    """Does this line open the digitisation stamp?"""
    body = (text or "").strip()
    if not body:
        return False
    if DIGITISED_RE.search(body) and collection_in(body):
        return True
    return collection_in(body) and len(body) < 60


def in_stamp(text):
    """Does this line belong to a stamp that has been opened?"""
    body = (text or "").strip()
    if not body:
        return False
    if collection_in(body):
        return True
    return bool(FUNDING_RE.search(body) or FOUNDER_RE.search(body)
                or ITEM_RE.search(body))


def stamp_lines(lines):
    """The lines of the digitisation stamp in a run of lines."""
    found = []
    inside = False
    for line in lines:
        text = line if isinstance(line, str) else getattr(line, "text", "")
        if not inside:
            if opens_stamp(text):
                inside = True
                found.append(line)
            continue
        if in_stamp(text):
            found.append(line)
            continue
        inside = False
    return found