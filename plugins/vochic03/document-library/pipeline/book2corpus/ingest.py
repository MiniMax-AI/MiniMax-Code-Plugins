"""Adapters: source files in, pages of lines out.

Only this layer knows what the source is.  Everything else works on the IR.
"""
import glob
import json
import os
import re
from collections import Counter

from .ir import Line, Page

MARKER_RE = re.compile(r"^\[(\d+\.\d+(?:\.\d+)?)\]")


def load_scan_jsonl(path):
    """Adapter for a scanned PDF that has been dumped to pages.jsonl."""
    pages = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            rec = json.loads(line)
            page = Page(pdf_page=rec["pdf_page"], leaf=rec["pdf_page"] - 1,
                        printed_page=(str(rec["printed_page"]) if rec["printed_page"] is not None else None),
                        height=rec.get("page_height", 647.8),
                        width=rec.get("page_width", 403.6),
                        header=rec.get("header", ""),
                        header_marker=rec.get("marker_top"))
            for b in rec.get("lines", []):
                page.lines.append(Line(text=b["text"], x0=b["x0"], x1=b["x1"],
                                       y0=b["y0"], y1=b["y1"], size=b["size"]))
            pages.append(page)
    return pages


def load_leaf_page_map(path):
    """The page map of the scan: leaf index -> printed page label."""
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as fh:
        return {int(k): v for k, v in json.load(fh).items()}


def apply_leaf_page_map(pages, mapping):
    """The scan's own page map wins; the OCR'd folio is only a cross-check."""
    for p in pages:
        if p.leaf in mapping:
            p.printed_page = mapping[p.leaf]


# ---------------------------------------------------------------- digital ---

HEADER_BAND = 60.0        # y below this is the running head
FOLIO_BAND = 45.0         # y above height-this is the foot of the page
MARK_SIZE = 8.5            # a reference mark is set smaller than the text


def _line_text(spans):
    """The line's text: the spans are contiguous pieces, so join them."""
    return "".join(s.get("text", "") for s in spans)


def load_digital_pdf(path, header_band=HEADER_BAND, folio_band=FOLIO_BAND,
                     mark_size=MARK_SIZE):
    """Adapter for a born-digital PDF: a real text layer with real fonts.

    The running head and the folio are furniture; reference marks (the
    superscript numbers a scholarly book uses for its endnotes) are read off
    the small type and kept with the line that carries them.
    """
    import fitz

    doc = fitz.open(path)
    pages = []
    for index in range(doc.page_count):
        page = doc[index]
        height, width = page.rect.height, page.rect.width
        obj = Page(pdf_page=index + 1, leaf=index, printed_page=None,
                   height=height, width=width)
        header, folio = [], None
        for block in page.get_text("dict").get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                # a span that carries only a space is still a space: dropping
                # it welds two words together ("ITS" + "CONSEQUENCES")
                spans = [s for s in line.get("spans", []) if s.get("text", "")]
                if not spans:
                    continue
                size = max(s.get("size", 0) for s in spans)
                # the line's face is the one that carries the most characters,
                # and a tie is broken by name: a set has no order, so an
                # arbitrary choice would change between runs
                weight = Counter()
                for s in spans:
                    weight[s.get("font", "")] += len(s.get("text", ""))
                main = sorted(weight, key=lambda f: (-weight[f], f))[0]
                lead = spans[0].get("font", "")
                x0, y0, x1, y1 = line["bbox"]
                # a reference mark is set smaller than the text: keep it, but
                # mark it so the reader can link it to the note it numbers
                parts = []
                marks = []
                for s in spans:
                    t = s.get("text", "")
                    if s.get("size", 99) <= mark_size and t.strip().isdigit():
                        marks.append(t.strip())
                        parts.append("[%s]" % t.strip())
                    else:
                        parts.append(t)
                text = "".join(parts)
                if y1 < header_band:
                    header.append((text, main, size))
                    continue
                if y0 > height - folio_band:
                    t = text.strip()
                    if re.fullmatch(r"[0-9ivxlcdm]{1,5}", t, re.I) and size >= 8.5:
                        folio = t
                        continue
                if not text.strip():
                    continue        # a line that carries only spaces is not text
                obj.lines.append(Line(text=text, x0=round(x0, 1), x1=round(x1, 1),
                                      y0=round(y0, 1), y1=round(y1, 1),
                                      size=round(size, 2), font=main, lead=lead,
                                      marks=marks))
        for text, font, size in header:
            if "Italic" in font:
                obj.header = text.strip()
            elif folio is None and re.fullmatch(r"[0-9ivxlcdm]{1,5}", text.strip(), re.I):
                folio = text.strip()
        if folio is None:
            # on a chapter's opening page the folio is dropped to the foot
            for index, line in enumerate(obj.lines):
                t = line.text.strip()
                if 8.5 <= line.size <= 9.4 and re.fullmatch(r"[0-9ivxlcdm]{1,5}", t, re.I):
                    folio = t
                    del obj.lines[index]   # the folio is furniture, not text
                    break
        obj.printed_page = folio
        pages.append(obj)
    return pages
