"""The counts line: what the reader says about the book it carries.

One function for each kind of reader, and the renderer and the gate both
call them.  The gate's independence does not come from a second
implementation of the wording - that would drift - it comes from
recomputing the numbers from the corpus and asking this module to write
them out.

The counts are bound to the reader by an explicit attribute,
data-gate="counts", not by a class name: a class name is presentation and
presentation changes, while the gate has to keep meaning.
"""

SEP = "\u00b7"


def law(counts):
    """The counts of a machine corpus: its chapters, its paragraphs, its notes."""
    counts = counts or {}
    return "%d chapters %s %d paragraphs %s %d footnotes" % (
        counts.get("chapters", 0), SEP,
        counts.get("paragraphs", 0), SEP,
        counts.get("footnotes", 0))


def notes(chapters, paragraphs, figures, pictures):
    """The counts of a study-notes book: what it holds and what it shows."""
    return "%d chapters %s %d paragraphs %s %d figures %s %d with pictures" % (
        chapters, SEP, paragraphs, SEP, figures, SEP, pictures)


def to_html(text):
    """The counts as they go into the reader: the dot as an entity."""
    return (text or "").replace(SEP, "&middot;")


def numbers(text):
    """The numbers in a counts line, in order."""
    out, number = [], ""
    for character in text or "":
        if character.isdigit():
            number += character
        elif number:
            out.append(int(number))
            number = ""
    if number:
        out.append(int(number))
    return out