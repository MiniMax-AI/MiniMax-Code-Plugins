#!/usr/bin/env python3
r"""Turn the notes corpora into books: an HTML reader for each.

    python3 scripts/md_corpus2html.py --corpus-root <library> \
        --library ~/Library/Mac\ Documents/com~apple~CloudDocs/Textbooks

Every book gets index.html (the reader), figures/ (the pictures it uses),
figures.json (what was used, with the hash of every file) and a report.  Each
book is checked against its own notes by a second, independent reading of the
source, and a book that fails the check is reported as failing rather than
quietly shipped.

Before anything is built the gate is itself checked: a reader with a
paragraph removed, a figure field changed, a link broken, an id duplicated
and an outside reference added must each be caught.

The build is a build system, so it behaves like one:

  * it measures itself (--profile says where the time went);
  * it does only what changed (a book whose inputs are unchanged is left
    alone, and --force says to redo it anyway);
  * it can be run in parallel (--jobs);
  * it writes the same bytes every time (the same inputs give the same
    reader, whatever order the folders are listed in);
  * it keeps a log of what it did (build-log.jsonl);
  * and every switch it has can be turned off (see SWITCHES below).
"""
import argparse
import hashlib
import json
import multiprocessing
import os
import re
import shutil
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import figures, index_block, notes, notes_gate
from book2corpus import stamp
from book2corpus.figures import ALGORITHM_VERSION

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATES = os.path.join(HERE, "book2corpus", "templates")
CACHE = os.path.expanduser("~/.cache/book2corpus")

# The switches.  Each has a default that does the right thing and an
# escape hatch that brings the older behaviour back, so a build can always
# be reproduced exactly as it was before a change.
SWITCHES = {
    "B2C_MATCH": ("on", "on|off",
                  "match pictures to figures; off builds the text only"),
    "B2C_ORDER": ("canonical", "canonical|legacy",
                  "the order the manifest and the candidates are written in"),
    "B2C_MD": ("on", "on|off",
               "render the notes' own markdown in the reader"),
    "B2C_JOBS": ("4", "a number",
                 "how many books to build at once"),
}


def switch(name):
    """A switch, with its default, and a warning if it is set to nonsense."""
    default, values, _ = SWITCHES[name]
    value = os.environ.get(name, default).strip().lower()
    allowed = values.split("|")
    if value not in allowed and not value.isdigit():
        print("warning: %s=%s is not one of %s; using %s"
              % (name, value, values, default))
        return default
    return value


def switch_report():
    out = {}
    for name, (default, values, meaning) in SWITCHES.items():
        out[name] = {"value": os.environ.get(name, default),
                     "default": default, "allowed": values, "meaning": meaning}
    return out


SAMPLE = """# A Chapter

Source: A Test Book (2026)

=== PAGE 7 (PDF page 9) ===

The first paragraph of the test book, long enough to be a sentence of its own.

[FIGURE 1]
TYPE: diagram
CAPTION: Figure 1.1 A test diagram
CONTENT: A box with an arrow pointing at another box, which is what a test diagram is.
TEXT IN FIGURE: none
--
"""


def self_test():
    """A gate that has never been seen to fail proves little."""
    failures = []
    work = tempfile.mkdtemp(prefix="book2corpus-gate-")
    try:
        corpus = os.path.join(work, "book")
        os.makedirs(os.path.join(corpus, "chapters"))
        with open(os.path.join(corpus, "chapters", "01 A Chapter.md"), "w",
                  encoding="utf-8") as fh:
            fh.write(SAMPLE)
        library = os.path.join(work, "library")
        os.makedirs(library)
        built = notes.build_book(corpus, library)
        meta = {"title": "A Test Book", "citation": "A Test Book (2026)"}
        html = notes.render_html(built, meta, TEMPLATES)
        problems = notes_gate.check(corpus, built, html)
        if problems:
            failures.append("the gate fails on a good reader: %s" % problems[:2])
            return failures
        mutations = {
            "a paragraph is removed": lambda text: re.sub(r'<p class="ptext"[^>]*>.*?</p>',
                                                          "", text, count=1, flags=re.S),
            "a figure field is changed": lambda text: text.replace("A box with an arrow",
                                                                   "A circle without an arrow"),
            "a link is broken": lambda text: text.replace('href="#ch-01"', 'href="#nowhere"'),
            "the contents loses a chapter": lambda text: text.replace(
                'class="chapter" data-chapter="1"', 'class="lost" data-chapter="1"'),
            "an id is used twice": lambda text: text.replace('id="ch-01"', 'id="t-01-0001"'),
            "the reader reaches outside": lambda text: text.replace("</body>",
                                                                     '<img src="http://example.com/x.png"></body>'),
        }
        for name, mutate in mutations.items():
            broken = mutate(html)
            if broken == html:
                failures.append("the mutation did nothing: %s" % name)
                continue
            if not notes_gate.check(corpus, built, broken):
                failures.append("the gate did not catch: %s" % name)
        return failures
    finally:
        shutil.rmtree(work, ignore_errors=True)


def book_meta(book_dir):
    """The book's own name and citation.

    The title is the book's own citation, as the notes give it, and not
    the name of the file the notes were made from: a reader whose title
    is a file name names the wrong thing.
    """
    title = os.path.basename(book_dir.rstrip("/"))
    citation = ""
    source = ""
    sources = []
    chapters = os.path.join(book_dir, "chapters")
    if os.path.isdir(chapters):
        for name in sorted(os.listdir(chapters)):
            if not name.endswith(".md"):
                continue
            with open(os.path.join(chapters, name), encoding="utf-8") as fh:
                for line in fh:
                    if line.startswith("Source:"):
                        sources.append(line.split(":", 1)[1].strip())
                        break
    if sources:
        source = sources[0]
        # the book own extent, not the first chapter: the pages run from
        # the first chapter first page to the last chapter last page
        pages = []
        for text in sources:
            found = re.search(r"PDF pages\s+([0-9]+)\s+to\s+([0-9]+)", text)
            if found:
                pages.append((int(found.group(1)), int(found.group(2))))
        if pages:
            first = min(p[0] for p in pages)
            last = max(p[1] for p in pages)
            source = re.sub(r",\s*PDF pages\s+[0-9]+\s+to\s+[0-9]+",
                            ", PDF pages %d to %d" % (first, last), source)
        citation = source
        title = re.split(r",\s*PDF pages\b", source)[0].strip()
        title = re.sub(r"\s*\(printed page.*$", "", title).strip()
    else:
        path = os.path.join(book_dir, "index.md")
        if os.path.exists(path):
            with open(path, encoding="utf-8") as fh:
                for line in fh:
                    if line.startswith("# "):
                        title = line[2:].strip()
                        break
    return {"title": title, "citation": citation}


def _sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def tool_state():
    """The tool that builds the readers: its hash and the files it covers.

    The closure is walked from the builders, so a change to code no
    reader depends on - the term tokeniser, say - does not invalidate
    every reader in the corpus.  A walk that cannot be trusted falls
    back to the whole package, which is the safe direction.
    """
    return stamp.tool_state(HERE)


def tool_hash():
    """The hash of the tool that builds the readers."""
    return tool_state()["hash"]


def environment_hash():
    """The hash of what the build depends on besides the notes.

    The Python that runs it, the Pillow that makes the pictures and the
    libwebp that encodes them: a different encoder writes different
    bytes, so the reader has to be built again.
    """
    parts = ["python=%d.%d" % (sys.version_info[0], sys.version_info[1])]
    try:
        import PIL
        parts.append("pillow=" + PIL.__version__)
        try:
            from PIL import features
            parts.append("webp=" + str(features.version("webp")))
        except Exception:
            parts.append("webp=unknown")
    except Exception:
        parts.append("pillow=missing")
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def switches_hash(args, embed, level, picture_base):
    """The hash of the switches that change what the reader says.

    The switches that only change how fast the build runs are not here:
    the number of jobs and the verbosity do not touch the bytes.
    """
    parts = ["embed=%s" % embed,
             "level=%s" % (level or ""),
             "picture_base=%s" % (picture_base or ""),
             "match=%s" % os.environ.get("B2C_MATCH", "on"),
             "order=%s" % os.environ.get("B2C_ORDER", "canonical"),
             "md=%s" % os.environ.get("B2C_MD", "on")]
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def corpus_file_hash(path):
    """The hash of a file of the corpus, or nothing when it is not there."""
    if not os.path.exists(path):
        return "absent"
    return _sha256_file(path)


def catalogue_slice_hash(records):
    """The hash of the catalogue's lines that belong to one book.

    The catalogue holds every book, so hashing it whole would rebuild
    every book when any one of them changes.  Each book takes its own
    slice, in a canonical order.
    """
    parts = []
    for record in records:
        item = json.dumps(record, sort_keys=True, ensure_ascii=False)
        parts.append((record.get("file") or "", item))
    parts.sort()
    return hashlib.sha256("\n".join(item for _file, item in parts)
                          .encode("utf-8")).hexdigest()


def picture_digests(library, records, cache):
    """The digest of every picture the book uses.

    The digest is of the content, not of the size and the date: a file
    that changed must change the reader.  The library lives in the cloud,
    and a picture that has not been read for a while costs a third of a
    second to open however small it is, so the digests are cached by the
    file's size and its date, and only a picture that moved is read
    again.  The cache is filled by scripts/warm_picture_cache.py.
    """
    parts = []
    todo = []
    for record in records:
        name = record.get("file")
        if not name:
            continue
        path = os.path.join(library, name)
        try:
            info = os.stat(path)
        except OSError:
            parts.append("%s:absent" % name)
            continue
        key = os.path.abspath(path)
        entry = cache.get(key)
        if not entry or entry[0] != info.st_size or entry[1] != info.st_mtime_ns:
            todo.append((name, key, info.st_size, info.st_mtime_ns, path))
            parts.append("%s:pending" % name)
        else:
            parts.append("%s:%s" % (name, entry[2]))
    if todo:
        workers = max(1, min(16, (os.cpu_count() or 4) * 2))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            digests = list(pool.map(_sha256_file, [item[4] for item in todo]))
        for item, digest in zip(todo, digests):
            name, key, size, mtime, _path = item
            cache[key] = [size, mtime, digest]
            parts.append("%s:%s" % (name, digest))
    parts.sort()
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def verdicts_slice_hash(path, book):
    """The hash of the verdicts that belong to one book.

    The verdicts are the evidence the picture policy rests on.  A new
    verdict for one book must not rebuild the others.
    """
    if not os.path.exists(path):
        return "absent"
    parts = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except Exception:
                continue
            if row.get("book") == book:
                parts.append(json.dumps(row, sort_keys=True, ensure_ascii=False))
    parts.sort()
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def stat_cache_path():
    """Where the digests of the library's pictures are kept."""
    os.makedirs(CACHE, exist_ok=True)
    return os.path.join(CACHE, "picture-stat.json")


def index_payload_for(corpus_root, book):
    """The compact block of cross-references this book's reader carries.

    The reader stands alone, so the build answers the corpus-wide question
    in advance and writes the answer into the page.  The full slice stays
    in the corpus index; the page carries only what it shows.
    """
    path = os.path.join(corpus_root, "index", "slices", "%s.json" % book)
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as fh:
        payload = json.load(fh)
    def link_to(other, anchor):
        return "../%s/index.html#%s" % (other, anchor)
    return index_block.build(payload.get("terms") or [], link_to=link_to)


def book_key(book_dir, book, tool, environment, switches, policy, verdicts,
             catalogue, pictures):
    """Everything a book's reader depends on, as one hash.

    This is Make's rule: a product is redone when an input is newer than
    the result.  The inputs are the notes, the builder, the environment
    it runs in, the switches it runs with, the catalogue's own lines for
    this book, the pictures it uses, the policy the pictures must obey
    and the demotions the audit wrote.
    """
    parts = [tool, environment, switches, policy, verdicts, catalogue,
             pictures, "algorithm=%d" % figures.ALGORITHM_VERSION]
    chapters = os.path.join(book_dir, "chapters")
    for name in sorted(os.listdir(chapters)):
        if name.endswith(".md"):
            parts.append(name + ":" + _sha256_file(os.path.join(chapters, name)))
    slice_path = os.path.join(os.path.dirname(os.path.abspath(book_dir)),
                             "index", "slices", "%s.json" % book)
    if os.path.exists(slice_path):
        parts.append("index:" + _sha256_file(slice_path))
    for name in ("demotions.json", "figure-audit.json", "audit-adjudication.json",
                 "golden.json"):
        path = os.path.join(book_dir, name)
        if os.path.exists(path):
            parts.append(name + ":" + _sha256_file(path))
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def index_slice_hash(corpus_root, book):
    """The hash of the index slice this book's reader shows."""
    return stamp.index_hash(corpus_root, book)


def stamp_html(html, corpus_root, book, tool, files=()):
    """The reader carries the stamp of what it was built from.

    A reader that cannot say what it was built from cannot be checked:
    the gate has to be able to tell a reader made from this index from
    one made from the index before it.  The files the tool hash covers
    are in the stamp too, so a mismatch can be explained and not
    guessed at.
    """
    return stamp.stamp_html(html, index_slice_hash(corpus_root, book), tool,
                            files)


def cache_path(corpus_root):
    os.makedirs(CACHE, exist_ok=True)
    name = hashlib.sha256(os.path.abspath(corpus_root).encode("utf-8")).hexdigest()[:16]
    return os.path.join(CACHE, "build-cache-%s.json" % name)


def log_path():
    os.makedirs(CACHE, exist_ok=True)
    return os.path.join(CACHE, "build-log.jsonl")


def write_log(record):
    """The audit trail: one line per build, with the switches in force."""
    with open(log_path(), "a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, sort_keys=True, ensure_ascii=False) + "\n")


def _build_one(job):
    """Build one book and write it.  Runs in its own process."""
    (corpus_root, library, folder, embed, picture_base, level) = job
    book_dir = os.path.join(corpus_root, folder)
    started = time.time()
    built = notes.build_book(book_dir, library, embed=embed, level=level,
                             picture_base=picture_base)
    if built is None:
        return None
    meta = book_meta(book_dir)
    index_payload = index_payload_for(corpus_root, folder)
    html = notes.render_html(built, meta, TEMPLATES, index_payload)
    # the stamp says what this reader was built from, so the gate can
    # tell it from one built from an older index
    html = stamp_html(html, corpus_root, folder, tool_hash(),
                     tool_state()["files"])
    size = len(html.encode("utf-8"))
    # a book that is too heavy to open gets smaller pictures, and a book
    # that is still too heavy keeps its pictures beside it instead of
    # inside it.  A book that borrows its pictures carries none, so there
    # is nothing to make smaller.
    if size > notes.SOFT_BUDGET and embed and not picture_base:
        for level_try in notes.LEVELS[1:]:
            built = notes.build_book(book_dir, library, embed=True, level=level_try,
                                     picture_base=picture_base)
            html = notes.render_html(built, meta, TEMPLATES, index_payload)
            size = len(html.encode("utf-8"))
            if size <= notes.SOFT_BUDGET:
                break
        else:
            built = notes.build_book(book_dir, library, embed=False,
                                     level=notes.LEVELS[-1], picture_base=picture_base)
            html = notes.render_html(built, meta, TEMPLATES, index_payload)
            size = len(html.encode("utf-8"))
    problems = notes_gate.check(book_dir, built, html, picture_base=picture_base)
    # the findings that are not failures: a picture that another figure's
    # description fits better is the audit's business, not the book's
    suspects = []
    if not picture_base:
        scan = notes_gate.Scan()
        scan.feed(html)
        suspects = notes_gate.swap_suspects(scan, built["manifest"],
                                            built.get("figure_map") or [])
    figures = sum(1 for c in built["chapters"] for b in c["blocks"]
                  if b["kind"] == "figure")
    attached = sum(1 for c in built["chapters"] for b in c["blocks"]
                   if b.get("image"))
    tiers = {}
    for chapter in built["chapters"]:
        for block in chapter["blocks"]:
            if block["kind"] == "figure":
                tier = block.get("tier") or "none"
                tiers[tier] = tiers.get(tier, 0) + 1
    if size > notes.HARD_BUDGET:
        problems.append("the reader is %.1f MB, over the %.0f MB ceiling"
                        % (size / 1e6, notes.HARD_BUDGET / 1e6))
    report = {"book": folder, "title": meta["title"],
              "algorithm": ALGORITHM_VERSION,
              "chapters": len(built["chapters"]),
              "paragraphs": sum(1 for c in built["chapters"] for b in c["blocks"]
                                if b["kind"] == "paragraph"),
              "figures": figures, "figures_with_pictures": attached,
              "tiers": tiers, "pictures_bytes": built["embedded_bytes"],
              "embedded": built["embed"], "html_bytes": size,
              "problems": problems, "suspects": suspects}
    if not problems:
        # the pictures the reader does not use are removed only now: a
        # build that failed its gate must leave the corpus as it was
        for name in built.get("stale_derivatives") or []:
            path = os.path.join(book_dir, "figures", name)
            if os.path.exists(path):
                os.remove(path)
        with open(os.path.join(book_dir, "index.html"), "w", encoding="utf-8") as fh:
            fh.write(html)
        slice_path = os.path.join(corpus_root, "index", "slices", "%s.json" % folder)
        if os.path.exists(slice_path):
            with open(slice_path, encoding="utf-8") as source:
                payload = json.load(source)
            with open(os.path.join(book_dir, "%s.index.json" % folder), "w",
                      encoding="utf-8") as fh:
                json.dump(payload, fh, indent=1, sort_keys=True,
                          ensure_ascii=False)
                fh.write("\n")
        with open(os.path.join(book_dir, "figures.json"), "w", encoding="utf-8") as fh:
            json.dump({"book": folder,
                       "algorithm": ALGORITHM_VERSION,
                       "figures": built["manifest"],
                       "figure_map": built.get("figure_map", [])},
                      fh, indent=1, ensure_ascii=False, sort_keys=True)
        with open(os.path.join(book_dir, "notes-report.json"), "w", encoding="utf-8") as fh:
            json.dump(report, fh, indent=1, ensure_ascii=False, sort_keys=True)
    return {"folder": folder, "report": report, "seconds": time.time() - started}


def main(argv=None):
    ap = argparse.ArgumentParser(prog="md_corpus2html.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--library", required=True)
    ap.add_argument("--books", default="", help="comma separated; default: every book")
    ap.add_argument("--no-embed", action="store_true",
                    help="reference the picture files instead of embedding them")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--picture-base", default="",
                    help="borrow the pictures from this host instead of carrying them")
    ap.add_argument("--force", action="store_true",
                    help="rebuild every book, even the ones whose inputs have not changed")
    ap.add_argument("--jobs", type=int, default=0,
                    help="how many books to build at once (default: from B2C_JOBS)")
    ap.add_argument("--profile", action="store_true",
                    help="say where the time went")
    args = ap.parse_args(argv)

    try:
        import PIL  # noqa: F401
    except ImportError:
        print("Pillow is needed to build the readers: pip install pillow")
        return 2
    failures = self_test()
    if failures:
        print("the gate's own checks failed, so nothing was built:")
        for failure in failures:
            print("  - %s" % failure)
        return 2

    wanted = [b.strip() for b in args.books.split(",") if b.strip()]
    folders = sorted(d for d in os.listdir(args.corpus_root)
                     if os.path.isdir(os.path.join(args.corpus_root, d, "chapters")))
    # a machine corpus keeps its own reader, in its own typography, with the
    # book's own paragraph numbers.  Its chapters are not notes, and feeding
    # them to the notes reader would throw that reader away.
    machine = [d for d in folders
               if os.path.exists(os.path.join(args.corpus_root, d, "paragraphs.jsonl"))]
    folders = [d for d in folders if d not in machine or d in wanted]
    if machine and not wanted:
        print("not touched (a machine corpus, with its own reader): %s"
              % ", ".join(machine))
    if wanted:
        folders = [f for f in folders if f in wanted]

    jobs = args.jobs or int(switch("B2C_JOBS") or 4)
    jobs = max(1, min(jobs, len(folders) or 1))
    embed = not args.no_embed
    picture_base = args.picture_base or None
    started = time.time()

    # the catalogue is read once, in this process; the children inherit it
    catalogue = notes._catalogue(args.library)

    tool = tool_hash()
    environment = environment_hash()
    switches = switches_hash(args, embed, None, picture_base)
    policy = corpus_file_hash(os.path.join(args.corpus_root, "picture-policy.json"))
    verdicts_path = os.path.join(args.corpus_root, "picture-verdicts.jsonl")
    # the digests of the library's pictures, kept between the builds so
    # that only a picture that changed is read again
    stat_file = stat_cache_path()
    stat_cache = {}
    if os.path.exists(stat_file):
        try:
            with open(stat_file, encoding="utf-8") as fh:
                stat_cache = json.load(fh)
        except Exception:
            stat_cache = {}

    cache_file = cache_path(args.corpus_root)
    cache = {}
    if os.path.exists(cache_file) and not args.force:
        try:
            with open(cache_file, encoding="utf-8") as fh:
                cache = json.load(fh).get("books", {})
        except Exception:
            cache = {}

    todo = []
    reused = []
    keys = {}
    for folder in folders:
        book_dir = os.path.join(args.corpus_root, folder)
        records = catalogue.get(folder) or []
        key = book_key(book_dir, folder, tool, environment, switches, policy,
                       verdicts_slice_hash(verdicts_path, folder),
                       catalogue_slice_hash(records),
                       picture_digests(args.library, records, stat_cache))
        keys[folder] = key
        reader = os.path.join(book_dir, "index.html")
        if (not args.force and not args.dry_run and cache.get(folder, {}).get("key") == key
                and os.path.exists(reader)):
            reused.append(folder)
            continue
        todo.append((args.corpus_root, args.library, folder, embed, picture_base, None))

    if reused:
        print("unchanged, so left alone (use --force to redo): %s"
              % ", ".join(reused))
    if not todo:
        print("nothing to do: every book is up to date")
        return 0

    results = []
    if jobs > 1 and len(todo) > 1:
        context = multiprocessing.get_context("fork")
        with context.Pool(processes=jobs) as pool:
            results = pool.map(_build_one, todo)
    else:
        results = [_build_one(job) for job in todo]

    summary = []
    failed = []
    for result in results:
        if result is None:
            continue
        folder = result["folder"]
        report = result["report"]
        summary.append(report)
        if report["problems"]:
            failed.append(folder)
        else:
            cache[folder] = {"key": keys.get(folder, ""),
                             "built": time.strftime("%Y-%m-%dT%H:%M:%S")}
        print("%-26s chapters=%-4d figures=%-5d pictures=%-5d %-6s html=%5.1f MB %5.1fs %s"
              % (folder, report["chapters"], report["figures"],
                 report["figures_with_pictures"],
                 "OK" if not report["problems"] else "FAILED",
                 report["html_bytes"] / 1e6, result["seconds"],
                 "" if not report["problems"] else report["problems"][:1]))

    if not args.dry_run:
        os.makedirs(os.path.dirname(cache_file), exist_ok=True)
        # the key of the whole corpus: the books' own keys, in order, and
        # the policy that governs them
        corpus_key = hashlib.sha256("\n".join("%s:%s" % (name, keys[name])
                                          for name in sorted(keys)
                                          ).encode("utf-8")).hexdigest()
        with open(cache_file, "w", encoding="utf-8") as fh:
            json.dump({"schema": 2, "tool": tool, "environment": environment,
                       "policy": policy, "corpus": corpus_key,
                       "books": cache}, fh, indent=1, sort_keys=True)
        with open(stat_file, "w", encoding="utf-8") as fh:
            json.dump(stat_cache, fh, indent=1, sort_keys=True)
        write_log({"time": time.strftime("%Y-%m-%dT%H:%M:%S"),
                   "corpus": os.path.abspath(args.corpus_root),
                   "switches": switch_report(),
                   "jobs": jobs,
                   "built": [r["folder"] for r in results if r],
                   "reused": reused,
                   "failed": failed,
                   "seconds": round(time.time() - started, 2)})

    total_figures = sum(r["figures"] for r in summary)
    total_pictures = sum(r["figures_with_pictures"] for r in summary)
    print()
    print("books: %d built, %d unchanged | figures: %d | with a picture: %d | failed: %d"
          % (len(summary), len(reused), total_figures, total_pictures, len(failed)))
    if failed:
        print("failed:", ", ".join(failed))
    if args.profile:
        print("time: %.1fs for %d books, %d at a time"
              % (time.time() - started, len(summary), jobs))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
