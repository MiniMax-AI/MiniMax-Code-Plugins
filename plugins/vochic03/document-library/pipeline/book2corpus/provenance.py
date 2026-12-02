"""Provenance: check that the corpus is the book it says it is.

The manifest records what book the corpus is: its title, its authors, its
year, its edition and its ISBN.  It deliberately records nothing about the
file the text was read from - not its name, not its hash, not the place it
came from.  Those identify a copy rather than a book, they have no place in
a study artefact, and a corpus that names its copy is a corpus that points
at where a copy can be found.

What is left is a check: the ISBN printed in the book's own front matter
must agree with the ISBN declared for the corpus, or the corpus is not the
book it claims to be.
"""
import re

ISBN_CANDIDATE_RE = re.compile(r"(?<![0-9])(?:[0-9][0-9 \-]{9,24}[0-9])(?![0-9])")


def _digits(text):
    return re.sub(r"[^0-9]", "", text)


def check_isbn(pages, declared, look_in=12):
    """Does the book's own front matter carry the ISBN the corpus declares?

    The candidate is found by shape - a run of digits with hyphens or
    spaces in it - and then compared digit for digit, so the publisher's
    own hyphenation does not matter.
    """
    if not declared:
        return {"declared_isbn": None, "checked": False}
    wanted = _digits(declared)
    if len(wanted) not in (10, 13):
        return {"declared_isbn": declared, "checked": False}
    for page in pages[:look_in]:
        text = getattr(page, "text", None)
        if text is None:
            text = " ".join(line.text for line in getattr(page, "lines", []) or [])
        for candidate in ISBN_CANDIDATE_RE.findall(text):
            if _digits(candidate) == wanted:
                return {"declared_isbn": declared, "checked": True,
                        "found_in_the_front_matter": True}
    return {"declared_isbn": declared, "checked": True,
            "found_in_the_front_matter": False,
            "note": "the ISBN was not read in the first %d pages" % look_in}
