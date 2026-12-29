#!/usr/bin/env python3
"""The held-out pairs: what the judge is measured against.

The judge that made the corpus verdicts is one model.  A model checked
against itself proves nothing, so a set of pairs with a known truth is
held back and planted in every batch, indistinguishable from the real
ones.  The judge's catch rate is then a measurement.

The truth here is not another model's opinion.  It is the book's own
numbering: the catalogue says which printed figure each picture is, and
the notes say which printed figure each figure block is.  A pair whose
two numbers agree is a pair of the same figure; a pair whose numbers
disagree is a pair of two different figures.  The hard ones are the
disagreeing pairs whose descriptions read alike: a judge that reads the
description instead of the picture will accept them, and must not.

    python3 scripts/make_heldout.py --corpus-root <corpus> --out <heldout.jsonl>
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

NUMBER_RE = re.compile(r"^\s*(?:fig(?:ure)?|table)?\.?\s*([0-9]+(?:[.\-][0-9]+)*)\s*$", re.I)
NUMBER_IN_TEXT_RE = re.compile(r"\b(?:fig(?:ure)?|table)\s*\.?\s*([0-9]+(?:[.\-][0-9]+)*)", re.I)


def number_of(text):
    """The printed figure number in a caption or a label."""
    if not text:
        return ""
    found = NUMBER_RE.match(text.strip())
    if found:
        return found.group(1).replace("-", ".")
    found = NUMBER_IN_TEXT_RE.search(text, re.I)
    if found:
        return found.group(1).replace("-", ".")
    return ""


def main(argv=None):
    ap = argparse.ArgumentParser(prog="make_heldout.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--library", default=os.path.expanduser(
        "~/Library/Mobile Documents/com~apple~CloudDocs/Textbooks"))
    ap.add_argument("--wrong", type=int, default=60)
    ap.add_argument("--right", type=int, default=60)
    args = ap.parse_args(argv)

    catalogue = {}
    index = os.path.join(args.library, "agent-index.jsonl")
    with open(index, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except Exception:
                continue
            if row.get("id"):
                catalogue[row["id"]] = row

    right = []
    wrong = []
    for book in sorted(os.listdir(args.corpus_root)):
        folder = os.path.join(args.corpus_root, book)
        manifest_path = os.path.join(folder, "figures.json")
        if not os.path.exists(manifest_path):
            continue
        with open(manifest_path, encoding="utf-8") as fh:
            manifest = json.load(fh)
        for figure in manifest.get("figure_map") or []:
            # the picture the figure was given, and the pictures it could
            # have been given: both are pairs the judge can be asked about
            candidates = [figure.get("image")] + list(figure.get("candidates") or [])
            for picture_id in candidates:
                if not picture_id:
                    continue
                record = catalogue.get(picture_id)
                if not record:
                    continue
                label = (figure.get("label") or "").strip()
                if not label or label.lower() in ("unnumbered", "none"):
                    continue
                mine = number_of(label)
                theirs = (number_of(record.get("figure") or "")
                          or number_of(record.get("caption") or ""))
                if not mine or not theirs:
                    continue
                row = {"picture": record.get("file"),
                       "picture_id": picture_id,
                       "book": book,
                       "figure_id": figure.get("id"),
                       "caption": (figure.get("caption") or ""),
                       "description": (figure.get("description") or ""),
                       "number": mine,
                       "picture_number": theirs,
                       "verified": True,
                       "source": "the books own numbering: the catalogue says which printed figure each picture is, and the notes say which figure each block is"}
                if mine == theirs:
                    if len(right) < args.right:
                        right.append(dict(row, truth="right"))
                elif len(wrong) < args.wrong:
                    wrong.append(dict(row, truth="wrong"))
    rows = right + wrong
    with open(args.out, "w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
    print("%d held-out pairs: %d right, %d wrong" % (len(rows), len(right), len(wrong)))
    print("the truth is the books own numbering, not a model")
    return 0


if __name__ == "__main__":
    sys.exit(main())
