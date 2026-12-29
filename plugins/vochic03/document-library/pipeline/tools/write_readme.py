#!/usr/bin/env python3
"""tools/write_readme.py - write the inventory section of the README from the
inventory.

    python3 tools/write_readme.py --corpus-root <library>

The README of a library is written by hand, and the section between the markers
is written by the build: the gate reads that section and checks it against the
inventory, so a number that moves and a README that does not is a failure.  This
rewrites the section and leaves the rest of the README alone.
"""
import argparse
import json
import os
import sys

BEGIN = "<!-- inventory:start -->"
END = "<!-- inventory:end -->"

LABELS = [("books", "books"),
          ("book entries (a term in a book)", "book_entries"),
          ("distinct names", "distinct_names"),
          ("names in more than one book", "names_in_more_than_one_book"),
          ("forms (a name two or more books share)", "forms"),
          ("held back (a name and not a sense)", "held_back"),
          ("concepts (a group of two or more books)", "concepts"),
          ("concept entries", "concept_entries"),
          ("refused entries", "refused_entries"),
          ("figure blocks", "figure_blocks"),
          ("numbered paragraphs", "paragraphs")]


def section_of(inventory):
    totals = inventory.get("totals") or {}
    lines = [BEGIN, "| What the corpus holds | How many |", "| --- | --- |"]
    for label, key in LABELS:
        lines.append("| " + label + " | " + str(totals.get(key)) + " |")
    gaps = inventory.get("gaps") or []
    if gaps:
        lines.append("| gaps | " + "; ".join(gap["name"] for gap in gaps) + " |")
    else:
        lines.append("| gaps | none |")
    lines.append("")
    lines.append("The identities that must hold, and that hold:")
    lines.append("")
    for item in inventory.get("identities") or []:
        if item.get("state") == "not_built":
            lines.append("* " + item["name"] + ": not built yet.")
            continue
        lines.append("* " + item["name"] + ": " + str(item.get("left"))
                     + " is " + str(item.get("right")) + ".")
    lines.append(END)
    return chr(10).join(lines) + chr(10)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="write_readme.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--readme", default="")
    ap.add_argument("--if-empty", action="store_true",
                    help="only initialise a blank inventory on the first build")
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    path = os.path.join(corpus, "index", "manifest", "inventory.json")
    try:
        with open(path, encoding="utf-8") as fh:
            inventory = json.load(fh)
    except Exception as error:
        print("FAILED: no inventory to write from:", error)
        return 1
    readme_path = args.readme or os.path.join(corpus, "README.md")
    if not os.path.exists(readme_path):
        print("FAILED: no README to write into:", readme_path)
        return 1
    with open(readme_path, encoding="utf-8") as fh:
        text = fh.read()
    if BEGIN not in text or END not in text:
        print("FAILED: the README has no marked inventory section")
        return 1
    if args.if_empty and text.split(BEGIN, 1)[1].split(END, 1)[0].strip():
        return 0
    head = text.split(BEGIN, 1)[0]
    tail = text.split(END, 1)[1]
    with open(readme_path, "w", encoding="utf-8") as fh:
        fh.write(head + section_of(inventory) + tail)
    print("the inventory section of the README is written")
    return 0


if __name__ == "__main__":
    sys.exit(main())