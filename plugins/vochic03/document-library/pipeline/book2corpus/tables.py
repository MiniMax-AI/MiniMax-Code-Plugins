"""The tables of cases and statutes, parsed.

The back matter of a law book lists the cases with the paragraphs that
discuss them, which makes it an oracle: a case name should occur in the
paragraph the table points at.  The same parser serves the corpus
artefact and the oracle, so the two cannot disagree about what the table
said.
"""
import re

REFS_RE = re.compile(r"((?:\d{1,2}\.\d{1,3})(?:\s*[-–]\s*\d{1,2}\.\d{1,3})?(?:,\s*\d{1,2}\.\d{1,3})*)\s*$")
JUNK_RUN_RE = re.compile(r"[A-Za-z.,'’*|]{10,}")


def _clean_entry(text):
    """Drop the OCR of the dot leaders, which is low-entropy junk."""
    def repl(m):
        run = m.group(0)
        letters = [c for c in run.lower() if c.isalpha()]
        if len(run) >= 10 and len(set(letters)) <= 3:
            return " | "
        return run
    out = JUNK_RUN_RE.sub(repl, text)
    out = re.sub(r"\s*\|\s*", " | ", out)
    return re.sub(r"\s+", " ", out).strip(" |")


def parse_table_line(line):
    """A flattened table line: name and citation, then the paragraph refs."""
    m = REFS_RE.search(line)
    if not m:
        return None
    refs_raw = m.group(1)
    head = line[:m.start()]
    if not head.strip():
        return None
    parts = [p.strip() for p in head.split("|") if p.strip()]
    refs = []
    for r in re.findall(r"\d{1,2}\.\d{1,3}", refs_raw):
        refs.append(r)
    entries = []
    for part in parts:
        part = _clean_entry(part)
        if part:
            entries.append(part)
    if not entries:
        return None
    return entries, refs


def table_leaves(book):
    """The pages that carry a table of cases or of statutes."""
    leaves = set()
    for page in getattr(book, "front_pages", []):
        if "Table" in (page.header or ""):
            leaves.add(page.leaf)
    return leaves


def table_rows(book):
    """Every row of every table: its entries and the paragraphs it cites."""
    leaves = table_leaves(book)
    rows = []
    for page in book.pages:
        if page.leaf not in leaves:
            continue
        for line in page.body:
            parsed = parse_table_line(line.text)
            if not parsed:
                continue
            entries, refs = parsed
            for entry in entries:
                rows.append({"source": page.header or "Table", "entry": entry,
                             "page": page.printed_page, "leaf": page.leaf,
                             "refs": refs})
    return rows


def table_lines(book):
    """Every line of every table of cases or of statutes.

    The lines are what the parser was asked to read, so a table whose lines
    cannot be read can be told apart from a table that was never there.
    """
    leaves = table_leaves(book)
    out = []
    for page in book.pages:
        if page.leaf not in leaves:
            continue
        for line in page.body:
            out.append((page, line))
    return out
