#!/usr/bin/env python3
"""Is the build reproducible?  Build the same book twice and compare.

The readers are committed to a repository, so the build that makes them
has to give the same bytes every time: on any machine, under any hash
seed, with the folders listed in any order, with the parse cache warm or
cold.  This test builds a small book of notes against a small catalogue of
pictures, twice, and compares the two readers byte for byte.

It also proves the test can see a difference: a control that must differ,
and a planted fault that must be caught.

    python3 scripts/check_reproducible.py
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(HERE, "scripts", "md_corpus2html.py")

NOTES = {
    "01 The first chapter.md": """# The first chapter

Source: A Test Book (2026)

=== PAGE 7 (PDF page 9) ===

The first paragraph of the test book, long enough to be a sentence of its own.

[FIGURE 1]
TYPE: diagram
CAPTION: Figure 1.1 A test diagram
CONTENT: A box with an arrow pointing at another box, which is what a test diagram is.
TEXT IN FIGURE: none
--

=== PAGE 8 (PDF page 10) ===

A second paragraph, with a figure that has no number.

[FIGURE unnumbered]
TYPE: illustration
CAPTION: A picture of a lamp
CONTENT: A lamp on a table, lit, standing next to a window.
TEXT IN FIGURE: none
--

[FIGURE unnumbered]
TYPE: photograph
CAPTION: A photograph of a chair
CONTENT: A wooden chair by a door, seen from the side, with a coat on its back.
TEXT IN FIGURE: none
--

[FIGURE unnumbered]
TYPE: diagram
CAPTION: A diagram of a door
CONTENT: A rectangle with an arrow pointing at it, which the catalogue does not describe.
TEXT IN FIGURE: none
--
""",
    "02 The second chapter.md": """# The second chapter

Source: A Test Book (2026)

=== PAGE 11 (PDF page 13) ===

A third paragraph, and a figure that the catalogue also holds.

[FIGURE 2]
TYPE: diagram
CAPTION: Figure 2.1 Another test diagram
CONTENT: Two circles joined by a line, which is what another test diagram is.
TEXT IN FIGURE: none
--

[FIGURE 2.2]
TYPE: diagram
CAPTION: Figure 2.2 A third test diagram
CONTENT: A circle with a dot in the middle, which is what a third test diagram is.
TEXT IN FIGURE: none
--
""",
}

# a one pixel PNG, the smallest picture a book can hold
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d494844520000000100000001080600000"
    "01f15c4890000000a49444154789c6300010000050001"
    "0d0a2db40000000049454e44ae426082")


RECORDS = [
    {"id": "Test-0001", "book": "Test", "file": "Test/chapters/one.png",
     "page": "7", "printed_page": "7", "chapter": "01 The first chapter",
     "caption": "Figure 1.1 A test diagram",
     "description": "A box with an arrow pointing at another box, which is what a test diagram is.",
     "figure": "1.1", "kind": "raster"},
    {"id": "Test-0002", "book": "Test", "file": "Test/chapters/two.png",
     "page": "8", "printed_page": "8", "chapter": "01 The first chapter",
     "caption": "A picture of a lamp",
     "description": "A lamp on a table, lit, standing next to a window.",
     "figure": "", "kind": "raster"},
    {"id": "Test-0004", "book": "Test", "file": "Test/chapters/four.png",
     "page": "8", "printed_page": "8", "chapter": "01 The first chapter",
     "caption": "A photograph of a chair",
     "description": "A wooden chair by a door, seen from the side, with a coat on its back.",
     "figure": "", "kind": "raster"},
    {"id": "Test-0003", "book": "Test", "file": "Test/chapters/three.png",
     "page": "11", "printed_page": "11", "chapter": "02 The second chapter",
     "caption": "Figure 2.1 Another test diagram",
     "description": "Two circles joined by a line, which is what another test diagram is.",
     "figure": "2.1", "kind": "raster"},
    {"id": "Test-0005", "book": "Test", "file": "Test/chapters/five.png",
     "page": "8", "printed_page": "8", "chapter": "01 The first chapter",
     "caption": "A picture of a window",
     "description": "A window with the curtains drawn back, showing a garden.",
     "figure": "", "kind": "raster"},
    {"id": "Test-0006", "book": "Test", "file": "Test/chapters/six.png",
     "page": "8", "printed_page": "8", "chapter": "01 The first chapter",
     "caption": "A picture of a tree",
     "description": "A tree in a garden, seen against the sky.",
     "figure": "", "kind": "raster"},
    {"id": "Test-0007", "book": "Test", "file": "Test/chapters/seven.png",
     "page": "11", "printed_page": "11", "chapter": "02 The second chapter",
     "caption": "Figure 2.2 A third test diagram",
     "description": "A circle with a dot in the middle, which is what a third test diagram is.",
     "figure": "2.2", "kind": "raster"},
]


# A book whose two figures the catalogue cannot tell apart: the same
# number, the same description, two pictures.  Nothing decides between
# them, so nothing may be claimed.
TIE_NOTES = {
    "01 The tie chapter.md": """# The tie chapter

Source: A Test Book (2026)

=== PAGE 3 (PDF page 5) ===

Two figures the catalogue cannot tell apart.

[FIGURE 1.1]
TYPE: diagram
CAPTION: Figure 1.1 A test diagram
CONTENT: A box with an arrow pointing at another box, which is what a test diagram is.
TEXT IN FIGURE: none
--

[FIGURE 1.1]
TYPE: diagram
CAPTION: Figure 1.1 A test diagram
CONTENT: A box with an arrow pointing at another box, which is what a test diagram is.
TEXT IN FIGURE: none
--
"""}

TIE_RECORDS = [
    {"id": "Tie-0001", "book": "Tie", "file": "Tie/chapters/one.png",
     "page": "3", "printed_page": "3", "chapter": "01 The tie chapter",
     "caption": "Figure 1.1 A test diagram",
     "description": "A box with an arrow pointing at another box, which is what a test diagram is.",
     "figure": "1.1", "kind": "raster"},
    {"id": "Tie-0002", "book": "Tie", "file": "Tie/chapters/two.png",
     "page": "3", "printed_page": "3", "chapter": "01 The tie chapter",
     "caption": "Figure 1.1 A test diagram",
     "description": "A box with an arrow pointing at another box, which is what a test diagram is.",
     "figure": "1.1", "kind": "raster"},
]


def records_in_order():
    """The catalogue records, in the order they are written by default."""
    return [dict(record) for record in RECORDS]


def picture_library(root, order=None):
    """A small catalogue: four pictures, one page of the test book holding
    two of them, so that one figure has more than one candidate."""
    os.makedirs(os.path.join(root, "book", "chapters"), exist_ok=True)
    records = records_in_order()
    for record in records:
        path = os.path.join(root, record["file"])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(PNG)
    with open(os.path.join(root, "agent-index.jsonl"), "w", encoding="utf-8") as fh:
        for record in (order if order is not None else records):
            fh.write(json.dumps(record, sort_keys=True) + '\n')


def notes_corpus(root, order, mutate=False):
    """The notes, written in the order given, so the folder listing differs."""
    book = os.path.join(root, "corpus", "Test")
    os.makedirs(os.path.join(book, "chapters"), exist_ok=True)
    for name in order:
        text = NOTES[name]
        if mutate and name.startswith("02"):
            text = text.replace("Figure 2.1 Another test diagram",
                                 "Figure 2.1 Another test diagram, changed")
        with open(os.path.join(book, "chapters", name), "w", encoding="utf-8") as fh:
            fh.write(text)
    return os.path.join(root, "corpus")


def tie_corpus(root):
    """A book whose figures the catalogue cannot tell apart."""
    book = os.path.join(root, "corpus", "Tie")
    os.makedirs(os.path.join(book, "chapters"), exist_ok=True)
    for name, text in TIE_NOTES.items():
        with open(os.path.join(book, "chapters", name), "w", encoding="utf-8") as fh:
            fh.write(text)
    return os.path.join(root, "corpus")


def tie_library(root, order=None):
    """The catalogue of the tie book: two pictures that look the same."""
    os.makedirs(os.path.join(root, "book", "chapters"), exist_ok=True)
    for record in TIE_RECORDS:
        path = os.path.join(root, record["file"])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(PNG)
    with open(os.path.join(root, "agent-index.jsonl"), "w", encoding="utf-8") as fh:
        for record in (order if order is not None else TIE_RECORDS):
            fh.write(json.dumps(record, sort_keys=True) + "\n")


def build(corpus, library, seed, env=None, order=None, force=True, books="Test",
         extra=None):
    """Build the book and return the bytes of what it wrote."""
    environment = dict(os.environ)
    environment["PYTHONHASHSEED"] = str(seed)
    if env:
        environment.update(env)
    command = [sys.executable, BUILD, "--corpus-root", corpus, "--library", library,
               "--books", books, "--jobs", "1"]
    if force:
        command.append("--force")
    if extra:
        command.extend(extra)
    result = subprocess.run(command, capture_output=True, text=True,
                            env=environment)
    if result.returncode:
        raise SystemExit("the build failed:\n%s\n%s" % (result.stdout, result.stderr))
    reader = os.path.join(corpus, books, "index.html")
    with open(reader, "rb") as fh:
        data = fh.read()
    with open(os.path.join(corpus, books, "figures.json"), "rb") as fh:
        manifest = fh.read()
    return data, manifest, result.stdout


def same(a, b):
    return hashlib.sha256(a).hexdigest() == hashlib.sha256(b).hexdigest()


def swapped_records():
    """The catalogue with two descriptions exchanged: a picture swapped."""
    records = records_in_order()
    by_id = {record["id"]: record for record in records}
    first = by_id["Test-0003"]["description"]
    second = by_id["Test-0007"]["description"]
    by_id["Test-0003"]["description"] = second
    by_id["Test-0007"]["description"] = first
    return records


def moved_records():
    """The catalogue with one picture taken from another book's folder."""
    records = records_in_order()
    for record in records:
        if record["id"] == "Test-0001":
            record["file"] = "Elsewhere/chapters/one.png"
    return records


def build_and_report(corpus, library, books="Test"):
    """Build and say what the gate said, without raising."""
    result = subprocess.run(
        [sys.executable, BUILD, "--corpus-root", corpus, "--library", library,
         "--books", books, "--force", "--jobs", "1"],
        capture_output=True, text=True)
    return result.returncode, result.stdout + result.stderr


def real_corpus():
    """The library the check compares a real book of, if there is one.

    The environment names it, and the settings of the run name it, and a
    library that has neither simply does without a real book.
    """
    corpus = os.environ.get("B2C_CORPUS_ROOT", "")
    if corpus:
        return corpus
    settings = os.path.join(HERE, "settings", "pipeline.json")
    if not os.path.exists(settings):
        return ""
    try:
        with open(settings, encoding="utf-8") as fh:
            return (json.load(fh) or {}).get("corpus_root") or ""
    except Exception:
        return ""


def real_book_check(work, corpus, checks):
    """A real book, with its pictures, built twice."""
    if not os.path.isdir(corpus):
        return
    candidates = []
    for name in sorted(os.listdir(corpus)):
        reader = os.path.join(corpus, name, "index.html")
        manifest = os.path.join(corpus, name, "figures.json")
        if not (os.path.exists(reader) and os.path.exists(manifest)):
            continue
        try:
            with open(manifest, encoding="utf-8") as fh:
                data = json.load(fh)
        except Exception:
            continue
        shown = sum(1 for f in data.get("figure_map", []) if f.get("image"))
        if shown < 10:
            continue
        candidates.append((os.path.getsize(reader), name))
    if not candidates:
        return
    candidates.sort()
    name = candidates[0][1]
    # the book, its notes and the policy that governs its pictures, copied
    # out of the corpus so that the corpus itself is not touched
    book_root = os.path.join(work, "real", "corpus", name)
    shutil.copytree(os.path.join(corpus, name, "chapters"),
                    os.path.join(book_root, "chapters"))
    for extra in ("picture-policy.json", "picture-verdicts.jsonl"):
        source = os.path.join(corpus, extra)
        if os.path.exists(source):
            shutil.copy(source, os.path.join(work, "real", "corpus", extra))
    library = os.environ.get("B2C_LIBRARY") or os.path.expanduser(
        "~/Library/Mobile Documents/com~apple~CloudDocs/Textbooks")
    if not os.path.isdir(library):
        return
    code, output = build_and_report(os.path.join(work, "real", "corpus"),
                                    library, books=name)
    ok = code == 0
    checks.append(("A real book passes its own gate", ok,
                   "passed" if ok else "failed:\n%s" % output[-600:]))
    if not ok:
        return
    reader = os.path.join(work, "real", "corpus", name, "index.html")
    with open(reader, "rb") as fh:
        data = fh.read()
    # every picture file is the file the manifest says it is
    with open(os.path.join(work, "real", "corpus", name, "figures.json"),
              encoding="utf-8") as fh:
        manifest = json.load(fh)
    bad = []
    for entry in manifest.get("figures", []):
        path = os.path.join(work, "real", "corpus", name, entry["derivative_file"])
        if not os.path.exists(path):
            bad.append(entry["derivative_file"])
            continue
        with open(path, "rb") as fh:
            digest = hashlib.sha256(fh.read()).hexdigest()
        if digest != entry.get("derivative_sha256"):
            bad.append(entry["derivative_file"])
    checks.append(("Every picture is the file the manifest says", not bad,
                   "they are" if not bad else "wrong: %s" % ", ".join(bad[:3])))
    # one picture, one figure, unless the sharing is declared
    shared = {}
    for figure in manifest.get("figure_map", []):
        if figure.get("image"):
            shared.setdefault(figure["image"], []).append(figure)
    undeclared = [image for image, group in shared.items()
                  if len(group) > 1 and not group[0].get("shared_with")]
    checks.append(("A picture is used by one figure, unless it is declared",
                   not undeclared,
                   "they are" if not undeclared else
                   "%d pictures are used twice" % len(undeclared)))


def main(argv=None):
    work = tempfile.mkdtemp(prefix="book2corpus-repro-")
    checks = []
    try:
        # two catalogues: the same pictures, written down in the other order
        library = os.path.join(work, "library")
        library_b = os.path.join(work, "library-b")
        picture_library(library)
        picture_library(library_b, order=list(reversed(records_in_order())))

        names = sorted(NOTES)
        forward = notes_corpus(os.path.join(work, "a"), names)
        backward = notes_corpus(os.path.join(work, "b"), list(reversed(names)))

        reader_a, manifest_a, _ = build(forward, library, 1)
        reader_b, manifest_b, _ = build(backward, library, 2)
        checks.append(("Hash seeds 1 and 2", same(reader_a, reader_b),
                       "the readers differ" if not same(reader_a, reader_b) else "the same, byte for byte"))
        checks.append(("The manifest, likewise", same(manifest_a, manifest_b),
                       "the same, byte for byte" if same(manifest_a, manifest_b) else "the manifests differ"))

        # the folders listed in the other order
        reader_c, _, _ = build(backward, library_b, 1)
        checks.append(("The catalogue in the other order", same(reader_a, reader_c),
                       "the same, byte for byte" if same(reader_a, reader_c) else "the readers differ"))

        # the control: the test must be able to see a difference
        control_a, _, _ = build(forward, library, 1,
                                 env={"B2C_MATCH": "off"})
        checks.append(("Matching off: the control",
                       not same(reader_a, control_a),
                       "the readers differ, as they must" if not same(reader_a, control_a)
                       else "the control did not differ: the test cannot see"))
        legacy, _, _ = build(forward, library, 1, env={"B2C_ORDER": "legacy"})
        checks.append(("The old order of the manifest: the control",
                       not same(manifest_a, legacy),
                       "the manifest differs, as it must"
                       if not same(manifest_a, legacy)
                       else "the control did not differ: the test cannot see"))

        # a planted fault: a caption changed must change the reader
        planted_corpus = notes_corpus(os.path.join(work, "c"), names, mutate=True)
        reader_d, _, _ = build(planted_corpus, library, 1)
        checks.append(("A planted change to a caption", not same(reader_a, reader_d),
                       "found" if not same(reader_a, reader_d) else "not found: the test is blind"))

        # an incremental build must give the same bytes as a clean one
        clean_corpus = notes_corpus(os.path.join(work, "inc-clean"), names)
        clean_reader, clean_manifest, _ = build(clean_corpus, library, 1)
        inc_corpus = notes_corpus(os.path.join(work, "inc"), names)
        build(inc_corpus, library, 1, force=False)
        chapter = os.path.join(inc_corpus, "Test", "chapters",
                               "02 The second chapter.md")
        os.utime(chapter, None)
        inc_reader, inc_manifest, output = build(inc_corpus, library, 1, force=False)
        checks.append(("An incremental build equals a clean one",
                       same(clean_reader, inc_reader)
                       and same(clean_manifest, inc_manifest),
                       "the same, byte for byte"
                       if same(clean_reader, inc_reader) else "the readers differ"))
        checks.append(("A book whose notes were touched is left alone",
                       "unchanged" in output,
                       "left alone" if "unchanged" in output
                       else "it was rebuilt: the key followed the date"))

        # the reader must not depend on the locale or the timezone
        for name, env in (("the locale", {"LC_ALL": "C"}),
                          ("the locale, in UTF-8", {"LC_ALL": "en_US.UTF-8"}),
                          ("the timezone", {"TZ": "UTC"}),
                          ("the timezone, east of it", {"TZ": "Pacific/Auckland"})):
            reader_x, _, _ = build(forward, library, 1, env=env)
            checks.append(("The reader does not depend on %s" % name,
                           same(reader_a, reader_x),
                           "it does not" if same(reader_a, reader_x)
                           else "the readers differ"))

        # a tie is a coin toss, and nothing may be claimed
        tie_lib = os.path.join(work, "tie-library")
        tie_library(tie_lib)
        tie_book = tie_corpus(os.path.join(work, "tie"))
        tie_reader, tie_manifest, _ = build(tie_book, tie_lib, 1, books="Tie")
        with open(os.path.join(tie_book, "Tie", "figures.json"),
                  encoding="utf-8") as fh:
            tie_map = json.load(fh)
        refusals = [f for f in tie_map.get("figure_map", []) if f.get("refusal")]
        tied = (len(refusals) == 2
                and all(r["refusal"].get("tie") for r in refusals)
                and all(r["refusal"].get("margin") == 0 for r in refusals))
        checks.append(("A tie is left unclaimed, with the margin written down",
                       tied,
                       "it is" if tied else "the figures claimed: %s"
                       % [f.get("tier") for f in tie_map.get("figure_map", [])]))
        orders = []
        for index, order in enumerate((TIE_RECORDS, list(reversed(TIE_RECORDS))), 1):
            lib = os.path.join(work, "tie-library-%d" % index)
            tie_library(lib, order=order)
            reader_x, _, _ = build(tie_book, lib, 1 + index, books="Tie")
            orders.append(reader_x)
        checks.append(("A tie gives the same reader whatever the order",
                       same(orders[0], orders[1]),
                       "it does" if same(orders[0], orders[1])
                       else "the readers differ"))

        # the planted faults: a picture swapped, and a picture moved
        swap_library = os.path.join(work, "swap-library")
        picture_library(swap_library, order=swapped_records())
        code, output = build_and_report(forward, swap_library)
        # the number the book printed stands against a description that
        # reads differently, so a swap is a finding for the audit and not
        # a failure of the book: it must be written down all the same
        suspects = []
        try:
            with open(os.path.join(forward, "Test", "notes-report.json"),
                      encoding="utf-8") as fh:
                suspects = json.load(fh).get("suspects") or []
        except Exception:
            suspects = []
        found = [s for s in suspects if "swapped" in s]
        checks.append(("A swapped picture is found and written down",
                       bool(found),
                       "found: %s" % found[0] if found
                       else "not found:\n%s" % output[-600:]))
        move_library = os.path.join(work, "move-library")
        picture_library(move_library, order=moved_records())
        code, output = build_and_report(forward, move_library)
        checks.append(("A picture moved from another book is caught",
                       code != 0 and "another book" in output,
                       "caught" if (code != 0 and "another book" in output)
                       else "not caught:\n%s" % output[-600:]))

        # and a real book, with its pictures: the library that is being
        # built, so that the check is not tied to one corpus
        real_book_check(work, os.path.expanduser(real_corpus()), checks)

        print("Reproducible build check")
        print()
        print("| Check | Result |")
        print("| --- | --- |")
        for name, ok, detail in checks:
            print("| %s | %s |" % (name, detail))
        print()
        failed = [name for name, ok, _ in checks if not ok]
        if failed:
            print("FAILED: %s" % ", ".join(failed))
            return 1
        print("every check held.")
        return 0
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
