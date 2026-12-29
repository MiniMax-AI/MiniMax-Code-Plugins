#!/usr/bin/env python3
"""Read a scanned book line by line, and keep the better of both readings.

The PDF's own text layer has the words but not the lines: its blocks merge
several printed lines into one, and on the McDermott scan one of them held
862 characters.  The paragraph joins, the hyphenation, the heading detection
and the footnote boundary all read that layer, so a merged line breaks every
one of them.

Tesseract reads the lines properly but leaves out a little text here and
there - about 0.9% of the book.  So this takes the line segmentation and
the wording from Tesseract, and the type size, and any text Tesseract
dropped, from the PDF's own blocks.  The result is one line per printed
line where the two agree, the complete text where they do not, and the real
type sizes for everything.

Output: the schema the scan adapter expects.

    {"pdf_page", "printed_page", "header", "marker_top", "page_height",
     "lines": [{"text", "x0", "x1", "y0", "y1", "size"}]}

and, beside it, a .meta.json with the settings and the hash of the layer,
so that the corpus can say how its text was read and a rebuild can be
checked against it.
"""
import argparse
import csv
import glob
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
from multiprocessing import Pool

import fitz

DPI = 360
PSM = "4"                      # one column, variable text sizes
AGREE = 0.9                    # how much of a block Tesseract must have read

MARKER_RE = re.compile(r"^\[(\d+\.\d+(?:\.\d+)?)\]")
ROMAN_RE = re.compile(r"^[ivxlcdm]+$")
NUM_RE = re.compile(r"^[0-9]{1,4}$")

# Leptonica cannot open a file under /tmp on macOS, where it is a symlink:
# it splits the path and looks for the tail in the working directory.
WORK = tempfile.mkdtemp(prefix="reocr-lines-")

_DOC = None
_OLD = None
_CONF = {}


def _doc(path):
    global _DOC
    if _DOC is None:
        _DOC = fitz.open(path)
    return _DOC


def _old(path):
    global _OLD
    if _OLD is None:
        _OLD = {}
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                rec = json.loads(line)
                _OLD[rec["pdf_page"]] = rec
    return _OLD


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ocr_lines(png, psm=PSM):
    """One entry per printed line: its text and its ink box in pixels."""
    out = subprocess.run(["tesseract", png, "stdout", "--psm", psm, "tsv"],
                         capture_output=True, text=True, errors="replace")
    groups = {}
    for row in csv.DictReader(io.StringIO(out.stdout), delimiter="\t",
                              quoting=csv.QUOTE_NONE):
        if row.get("level") != "5":
            continue
        text = (row.get("text") or "").strip()
        if not text:
            continue
        key = (row["block_num"], row["par_num"], row["line_num"])
        g = groups.setdefault(key, {"l": [], "t": [], "r": [], "b": [], "w": []})
        left, top = int(row["left"]), int(row["top"])
        width, height = int(row["width"]), int(row["height"])
        g["l"].append(left); g["t"].append(top)
        g["r"].append(left + width); g["b"].append(top + height)
        g["w"].append(text)
    lines = []
    for g in groups.values():
        lines.append({"text": " ".join(g["w"]), "x0": min(g["l"]), "x1": max(g["r"]),
                      "y0": min(g["t"]), "y1": max(g["b"])})
    lines.sort(key=lambda l: (l["y0"], l["x0"]))
    return lines


def _scale(line, factor):
    return {"text": line["text"], "x0": round(line["x0"] * factor, 1),
            "x1": round(line["x1"] * factor, 1), "y0": round(line["y0"] * factor, 1),
            "y1": round(line["y1"] * factor, 1)}


def page_record(index):
    """One page of the scan: Tesseract's lines, filled in from the PDF's blocks."""
    doc = _doc(_CONF["pdf"])
    page = doc[index]
    height = page.rect.height
    zoom = _CONF["dpi"] / 72.0
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), colorspace=fitz.csGRAY)
    png = os.path.join(WORK, "p_%d.png" % index)
    pix.save(png)
    try:
        raw = ocr_lines(png, _CONF["psm"])
    finally:
        os.remove(png)
    scale = 72.0 / _CONF["dpi"]
    new = [_scale(line, scale) for line in raw]

    old = _old(_CONF["pages"]).get(index + 1, {"lines": []})
    blocks = sorted(old.get("lines", []), key=lambda b: b["y0"])

    # the blocks of the PDF's own layer, and the new lines inside each
    used = set()
    merged = []
    for block in blocks:
        inside = []
        for j, line in enumerate(new):
            if j in used:
                continue
            mid = (line["y0"] + line["y1"]) / 2.0
            if block["y0"] - 1 <= mid <= block["y1"] + 1:
                inside.append((j, line))
                used.add(j)
        got = sum(len(line["text"]) for _, line in inside)
        if inside and got >= _CONF["agree"] * len(block["text"]):
            # the two agree: keep the new reading, with the old type size
            for _, line in inside:
                merged.append((line["y0"], dict(line, size=block.get("size") or 0)))
        else:
            # the new reading dropped text here: keep the PDF's own words
            merged.append((block["y0"], dict(block)))
    # lines the PDF's blocks do not cover at all
    for j, line in enumerate(new):
        if j not in used:
            merged.append((line["y0"], dict(line, size=round(
                max(1.0, (line["y1"] - line["y0"]) / 0.8), 2))))

    merged.sort(key=lambda t: (t[0], t[1]["x0"]))
    printed = None
    header = ""
    marker_top = None
    lines = []
    for _, line in merged:
        text = re.sub(r"\s+", " ", line["text"]).strip()
        if not text:
            continue
        if line["y0"] > height - 48:
            if NUM_RE.match(text):
                printed = int(text)
                continue
            if ROMAN_RE.match(text.lower()):
                printed = text.lower()
                continue
            if len(text) <= 5:
                continue
        if line["y1"] < 42:
            found = MARKER_RE.match(text)
            if found:
                marker_top = found.group(1)
            else:
                header = text
            continue
        if not line.get("size"):
            line["size"] = round(max(1.0, (line["y1"] - line["y0"]) / 0.8), 2)
        lines.append({"text": text, "x0": line["x0"], "x1": line["x1"],
                      "y0": line["y0"], "y1": line["y1"], "size": round(line["size"], 2)})
    return {"pdf_page": index + 1, "printed_page": printed, "header": header,
            "marker_top": marker_top, "page_height": round(height, 1), "lines": lines}


def main(argv=None):
    ap = argparse.ArgumentParser(prog="reocr_lines.py")
    ap.add_argument("--pdf", help="the scanned PDF")
    ap.add_argument("--pdf-glob", help="a glob for the scanned PDF")
    ap.add_argument("--pages", required=True,
                    help="pages.jsonl from the PDF's own text layer")
    ap.add_argument("--out", required=True, help="the line layer to write")
    ap.add_argument("--dpi", type=int, default=DPI)
    ap.add_argument("--psm", default=PSM)
    ap.add_argument("--agree", type=float, default=AGREE)
    ap.add_argument("--workers", type=int, default=min(10, os.cpu_count() or 4))
    args = ap.parse_args(argv)

    pdf = args.pdf
    if not pdf:
        matches = sorted(glob.glob(args.pdf_glob or ""))
        if not matches:
            ap.error("--pdf or --pdf-glob must find the PDF")
        pdf = matches[-1]
    _CONF.update({"pdf": pdf, "pages": args.pages, "dpi": args.dpi,
                  "psm": args.psm, "agree": args.agree})

    doc = fitz.open(pdf)
    total = doc.page_count
    os.environ["OMP_THREAD_LIMIT"] = "1"
    with open(args.out, "w", encoding="utf-8") as fh, Pool(args.workers) as pool:
        for i, rec in enumerate(pool.imap(page_record, range(total), chunksize=4)):
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
            if (i + 1) % 100 == 0:
                print("  %d / %d pages" % (i + 1, total), flush=True)
    meta = {"pdf": pdf, "pdf_sha256": sha256_of(pdf),
            "pages_layer": args.pages, "pages_sha256": sha256_of(args.pages),
            "dpi": args.dpi, "psm": args.psm, "agree": args.agree,
            "pages": total, "out": args.out, "out_sha256": sha256_of(args.out)}
    with open(args.out + ".meta.json", "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2)
    print("pages: %d | out: %s (%.1f MB) | sha256: %s"
          % (total, args.out, os.path.getsize(args.out) / 1024 / 1024,
             meta["out_sha256"]))


if __name__ == "__main__":
    main()
