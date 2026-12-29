#!/usr/bin/env python3
"""scripts/apply_admission.py - write the terms files from the replay.

Written 27 Nov 2026 by MCode, after the ruling of Claude Fable 5.2 on the
systematic admission of terms (the ruling that the index must be rebuilt
from the replayed output, not merely re-scored).

WHAT IT DOES
The replay decides, for every name the model ever proposed, whether the
new rules admit it.  This script writes that decision back into the
corpus: the terms file of each book is rebuilt from the names the new
rules admit, the names they refuse are taken out, and the names that were
refused by the old rules and are admitted by the new ones are put in,
with the chapter they were named in.

Nothing here calls a model.  The names are already stored; this is the
bookkeeping.

    python3 scripts/apply_admission.py --corpus-root <corpus> --dry-run
    python3 scripts/apply_admission.py --corpus-root <corpus>

What it writes:

    index/terms/<book>.jsonl    the terms of one book, under the new rules
    index/admission/apply.json   what was added, what was taken out, and why
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import admission
from book2corpus import terms as old_terms


def read_jsonl(path):
    if not os.path.exists(path):
        return []
    out = []
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except ValueError:
                    continue
    return out


def write_jsonl(path, rows):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    os.replace(tmp, path)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    corpus = args.corpus_root
    admission_dir = os.path.join(corpus, "index", "admission")
    report_path = os.path.join(admission_dir, "replay.json")
    if not os.path.exists(report_path):
        print("no replay at index/admission/replay.json - run replay_admission.py")
        return 1
    with open(report_path, encoding="utf-8") as handle:
        replay = json.load(handle)

    # the names the new rules admit, per book, with the chapter they
    # were named in
    admitted = {}
    folder = os.path.join(admission_dir, "admitted")
    if os.path.isdir(folder):
        for name in sorted(os.listdir(folder)):
            if not name.endswith(".jsonl"):
                continue
            book = name[:-6]
            admitted[book] = set()
            for row in read_jsonl(os.path.join(folder, name)):
                if row.get("term"):
                    admitted[book].add(row["term"])

    # the chapter each name was named in, from the stored calls
    scopes = {}
    for record in read_jsonl(os.path.join(corpus, "index", "cache", "terms.jsonl")):
        book = record.get("book", "")
        chapter = record.get("chapter", "")
        for name in record.get("admitted") or []:
            scopes.setdefault(book, {}).setdefault(name, set()).add(chapter)
        for item in record.get("rejected") or []:
            name = item.get("term") if isinstance(item, dict) else str(item)
            if name:
                scopes.setdefault(book, {}).setdefault(name, set()).add(chapter)

    # what the replay decided for every name it scored
    decisions = {}
    folder = os.path.join(admission_dir, "decisions")
    if os.path.isdir(folder):
        for name in sorted(os.listdir(folder)):
            if not name.endswith(".jsonl"):
                continue
            book = name[:-6]
            decisions[book] = {}
            for row in read_jsonl(os.path.join(folder, name)):
                if row.get("label"):
                    decisions[book][row["label"]] = row.get("verdict")

    summary = {}
    changed_books = []
    for book in sorted(admitted):
        path = os.path.join(corpus, "index", "terms", book + ".jsonl")
        rows = read_jsonl(path)
        if not rows:
            continue
        keep, dropped = [], []
        seen = set()
        seen_canon = set()
        for row in rows:
            label = row.get("label", "")
            verdict = decisions.get(book, {}).get(label)
            if verdict is None:
                # a record the replay never scored: the law books' defined
                # terms and the like.  The rules decide it, without the
                # verbatim check, so nothing is lost by accident.
                verdict = admission.admit(label).get("verdict")
            if verdict == admission.ADMIT or label in admitted[book]:
                # the canonical is the name under the rules of today: a
                # plural is filed under its singular, so a name the rules
                # have moved is written the way the rules write it now.
                # The term id is the book own name of the term, and it
                # carries the canonical, so it moves with it.
                canonical = old_terms.canonical_form(label)
                if row.get("canonical") != canonical:
                    row = dict(row)
                    row["canonical"] = canonical
                    term_id = row.get("term_id") or ""
                    if not term_id.startswith("law:"):
                        row["term_id"] = "%s:%s" % (book, canonical)
                keep.append(row)
                seen.add(label)
                seen_canon.add(canonical)
            else:
                dropped.append({"term": label,
                                "reason": "the new rules do not admit it"})
        added = []
        for label in sorted(admitted[book]):
            if label in seen:
                continue
            canonical = old_terms.canonical_form(label)
            if canonical in seen_canon:
                continue
            chapters = sorted(scopes.get(book, {}).get(label, []))
            added.append({"canonical": canonical, "definition": None,
                          "kind": "named", "label": label,
                          "scope": chapters[0] if chapters else "",
                          "term_id": "%s:%s" % (book, canonical)})
        summary[book] = {"kept": len(keep), "added": len(added),
                         "dropped": len(dropped)}
        if added or dropped:
            changed_books.append(book)
        if not args.dry_run:
            write_jsonl(path, keep + added)
            with open(os.path.join(admission_dir, "dropped-%s.jsonl" % book),
                      "w", encoding="utf-8") as handle:
                for row in dropped:
                    handle.write(json.dumps(row, ensure_ascii=False) + "\n")

    totals = {
        "books": len(summary),
        "kept": sum(v["kept"] for v in summary.values()),
        "added": sum(v["added"] for v in summary.values()),
        "dropped": sum(v["dropped"] for v in summary.values()),
        "rules_version": admission.RULES_VERSION,
        "dry_run": bool(args.dry_run),
    }
    out = os.path.join(admission_dir, "apply.json")
    if not args.dry_run:
        with open(out, "w", encoding="utf-8") as handle:
            json.dump({"totals": totals, "per_book": summary}, handle,
                      indent=1, ensure_ascii=False)
    print("%s: kept %d, added %d, dropped %d across %d books"
          % ("DRY RUN" if args.dry_run else "written", totals["kept"],
             totals["added"], totals["dropped"], totals["books"]))
    for book in changed_books[:12]:
        s = summary[book]
        print("  %-26s +%-5d -%d" % (book, s["added"], s["dropped"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
