#!/usr/bin/env python3
"""scripts/build_read_packets.py - the packets a blind read is given.

A blind read of the figures needs a packet per figure: the description the
book gives, and the picture the figure claims.  The picture has to be a file
that exists, or the reader is asked about nothing.  The packet therefore
resolves the picture id to a file, and says where it found it.

The pictures live in the library's catalogue (`agent-index.jsonl`), which names
the file of every picture the extraction made - the corpus keeps only the
pictures it claims, and the pictures a demotion names are usually among the
ones the corpus does not keep.  A picture that is in the corpus's own figures
directory is used from there.

A picture that cannot be resolved is not written into a packet: it is named in
`unresolved.jsonl` and the run exits 2, so that a read cannot be scored over
forms nobody saw.

The figures to read are the demotions the audit decided and has not applied
(`index/manifest/figure-demotions.json`) and a matched number of kept
pictures from the same books, drawn with the seed the rule names.

    python3 scripts/build_read_packets.py --corpus-root <corpus> \
        --library <library> --out <packets> [--batches 6] [--seed 20261128]
"""
import argparse
import collections
import json
import os
import random
import sys


def read_jsonl(path):
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                try:
                    rows.append(json.loads(line))
                except ValueError:
                    continue
    return rows


def catalogue(library):
    """Every picture the library holds, by its id."""
    out = {}
    for row in read_jsonl(os.path.join(library, "agent-index.jsonl")):
        if row.get("id"):
            out[row["id"]] = row
    return out


def resolve(picture, book, corpus, catalogue, library):
    """The file of a picture, or nothing: where it is, and whether it is there."""
    if not picture:
        return "", "no picture named"
    name = picture + ".webp"
    local = os.path.join(corpus, book, "figures", name)
    if os.path.exists(local):
        return local, "the corpus"
    entry = catalogue.get(picture)
    if entry and entry.get("file"):
        path = os.path.join(library, entry["file"])
        if os.path.exists(path):
            return path, "the library"
        return "", "the catalogue names a file that is not there"
    return "", "the catalogue does not hold it"


def figure_map(corpus, books):
    blocks = {}
    for book in books:
        path = os.path.join(corpus, book, "figures.json")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        for entry in data.get("figure_map") or []:
            blocks[(book, entry.get("id"))] = entry
    return blocks


def audited_pictures(corpus, books):
    """The picture the audit judged for each figure, from the audit's own record.

    A demotion names the figure, and the figure may name no picture any more:
    the corpus keeps the pictures it claims, and a demoted figure's picture
    is often among the ones it does not keep.  The audit's verdict names both,
    so that is where the picture comes from.
    """
    out = {}
    for book in books:
        path = os.path.join(corpus, book, "figure-audit.json")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        for tier, block in (data.get("tiers") or {}).items():
            for verdict in block.get("verdicts") or []:
                figure_id = verdict.get("figure_id")
                picture = verdict.get("id")
                if figure_id and picture:
                    out[(book, figure_id)] = picture
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(prog="build_read_packets.py")
    ap.add_argument("--corpus-root", default=os.path.expanduser(
                        "<library>"))
    ap.add_argument("--library", default=os.path.expanduser(
                        "~/Library/Mobile Documents/com~apple~CloudDocs/Textbooks"))
    ap.add_argument("--out", required=True)
    ap.add_argument("--batches", type=int, default=6)
    ap.add_argument("--seed", type=int, default=20261128)
    ap.add_argument("--controls", type=int, default=0,
                    help="how many kept pictures to read beside the demotions")
    ap.add_argument("--only", default="both",
                    choices=("both", "demotions", "controls"),
                    help="which packets to write")
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    library = os.path.abspath(os.path.expanduser(args.library))
    out_dir = os.path.abspath(os.path.expanduser(args.out))
    os.makedirs(out_dir, exist_ok=True)

    manifest_path = os.path.join(corpus, "index", "manifest",
                                 "figure-demotions.json")
    with open(manifest_path, encoding="utf-8") as fh:
        manifest = json.load(fh)
    demoted = manifest.get("decided") or {}
    books = sorted(demoted)
    blocks = figure_map(corpus, books)
    audited = audited_pictures(corpus, books)
    cat = catalogue(library)

    items = []
    for book in books:
        for figure_id in sorted(demoted[book]):
            entry = blocks.get((book, figure_id))
            if entry is None:
                continue
            candidates = entry.get("candidates") or []
            picture = candidates[0] if candidates else ""
            if not picture:
                picture = audited.get((book, figure_id)) or ""
            items.append({"book": book, "figure": figure_id,
                          "picture": picture,
                          "caption": entry.get("caption") or "none",
                          "description": entry.get("description") or "none",
                          "tier": entry.get("tier"), "kind": "demotion"})

    # the controls: pictures the corpus keeps, in the tiers the demotions
    # are in, from figures the audit did not demote.  A control is a picture
    # the reader shows, so that "judged demotable" means the judge would
    # have taken a good picture away.
    demoted_figures = set((row["book"], row["figure"]) for row in items)
    tiers = set(row["tier"] for row in items)
    per_book = collections.Counter(row["book"] for row in items)
    kept = collections.defaultdict(list)
    for (book, figure_id), entry in blocks.items():
        image = entry.get("image")
        if not image or (book, figure_id) in demoted_figures:
            continue
        if entry.get("tier") not in tiers:
            continue
        kept[book].append((figure_id, image, entry))
    controls = []
    for book, count in per_book.items():
        pool = sorted(kept.get(book) or [])
        random.Random(args.seed).shuffle(pool)
        for figure_id, image, entry in pool[:count]:
            controls.append({"book": book, "figure": figure_id,
                             "picture": image,
                             "caption": entry.get("caption") or "none",
                             "description": entry.get("description") or "none",
                             "tier": entry.get("tier"), "kind": "control"})

    unresolved = []
    for row in items + controls:
        path, where = resolve(row["picture"], row["book"], corpus, cat, library)
        row["image"] = path
        row["where"] = where
        if not path:
            unresolved.append({"book": row["book"], "figure": row["figure"],
                               "picture": row["picture"], "reason": where})
    print("the demotions: %d | the controls: %d | unresolved: %d"
          % (len(items), len(controls), len(unresolved)))
    where = collections.Counter(row["where"] for row in items + controls)
    print("where the pictures came from:", dict(where))
    if unresolved:
        with open(os.path.join(out_dir, "unresolved.jsonl"), "w",
                  encoding="utf-8") as fh:
            for row in unresolved:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")
        print("the figures whose picture could not be found are written to:",
              os.path.join(out_dir, "unresolved.jsonl"))
        return 2

    rows = items + controls
    if args.only == "demotions":
        rows = items
    elif args.only == "controls":
        rows = controls
    random.Random(args.seed).shuffle(rows)
    batches = max(1, args.batches)
    size = (len(rows) + batches - 1) // batches
    number = 0
    for start in range(0, len(rows), size):
        chunk = rows[start:start + size]
        number += 1
        path = os.path.join(out_dir, "batch %d of %d.jsonl" % (number, batches))
        with open(path, "w", encoding="utf-8") as fh:
            for row in chunk:
                # the packet does not say which figures the judge wanted
                # demoted and which are the controls: that is in labels.json,
                # and a reader that can tell them apart is not blind
                packet = {key: row[key] for key in
                          ("book", "figure", "picture", "image", "caption",
                           "description", "tier")}
                fh.write(json.dumps(packet, ensure_ascii=False) + "\n")
        print("wrote", path, len(chunk), "figures")
    with open(os.path.join(out_dir, "labels.json"), "w", encoding="utf-8") as fh:
        json.dump({"demotions": [[row["book"], row["figure"]] for row in items],
                   "controls": [[row["book"], row["figure"]] for row in controls],
                   "seed": args.seed}, fh, indent=1)
    print("the labels are written to", os.path.join(out_dir, "labels.json"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
