#!/usr/bin/env python3
"""Does the history of the corpus carry the traces of the copy?

A corpus artefact records the book, not the copy, and that holds for the
history as well: a commit that carries the name of the place the file was
downloaded from is the same trace in a different place, and a reader who
knows the hash of the commit can still read the blob.

    python3 scripts/check_history_traces.py --corpus-root <corpus> [--fresh]

Every blob of every ref is read once, and the blobs already scanned are
remembered, so that the second run is quick.  The commit messages are
read too: a message that names the collection is a trace as well.

The patterns live here, in the tool, and not in the corpus repository:
the corpus must not carry them, and this file is not part of it.
"""
import argparse
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

# the places a copy is downloaded from
COLLECTIONS = ("Anna's Archive", "Anna\u2019s Archive", "Internet Archive",
               "Archive.org", "Z-Library", "Library Genesis", "libgen",
               "libgen.li", "z-lib", "Open Library", "HathiTrust")


def needles():
    """The patterns, and what each one is called."""
    out = []
    out.append(("a collection name",
                 re.compile("|".join(re.escape(name) for name in COLLECTIONS)
                            .encode("utf-8"), re.IGNORECASE)))
    out.append(("the stamp of the digitisation",
                 re.compile(r"digitiz?ed\s+by".encode("utf-8"), re.IGNORECASE)))
    # the name of the file the book was read from: only where the line says
    # the file came from somewhere, because a book that mentions a file of
    # its own is the book
    out.append(("the name of the file the book was read from",
                 re.compile(r"(downloaded?|saved|copied|obtained|retrieved|scraped|"
                            r"extracted from|source file|the file|read from)[^\n]{0,80}"
                            r"\.(pdf|epub|djvu|mobi|azw3|rar|zip)\b".encode("utf-8"),
                            re.IGNORECASE)))
    return out


NEEDLES = needles()


def is_provenance(line):
    """Is this line one of the pipeline own headers?"""
    body = (line or "").strip()
    return body.startswith("Source:") or body.startswith("# ")


def which(blob):
    """The patterns a blob carries."""
    out = []
    for label, pattern in NEEDLES:
        match = pattern.search(blob)
        if not match:
            continue
        if label.startswith("the name of the file"):
            start = match.start()
            line_start = blob.rfind(b"\n", 0, start) + 1
            line_end = blob.find(b"\n", start)
            if line_end < 0:
                line_end = len(blob)
            line = blob[line_start:line_end].decode("utf-8", "replace")
            if not is_provenance(line):
                # the book own reference list, not the pipeline own header
                continue
        out.append(label)
    return out


def object_list(repo):
    """Every blob of every ref, with the path it was found at."""
    out = subprocess.run(["git", "-C", repo, "rev-list", "--objects", "--all"],
                         capture_output=True, text=True)
    rows = []
    for line in out.stdout.splitlines():
        parts = line.split(" ", 1)
        if len(parts) == 2 and parts[1]:
            rows.append((parts[0], parts[1]))
    return rows


def commit_messages(repo):
    """Every commit message in the history."""
    out = subprocess.run(["git", "-C", repo, "log", "--all", "--format=%H%x00%B%x00"],
                         capture_output=True, text=True)
    return out.stdout.split("\x00")


def scan_blobs(repo, shas):
    """The blobs that carry a trace, read through one batch process."""
    hits = []
    proc = subprocess.Popen(["git", "-C", repo, "cat-file", "--batch"],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    chunk = []

    def read_chunk(chunk):
        for sha in chunk:
            header = proc.stdout.readline().decode("utf-8", "replace").split()
            if len(header) < 3:
                continue
            size = int(header[2])
            blob = proc.stdout.read(size)
            proc.stdout.read(1)
            labels = which(blob)
            if labels:
                hits.append((sha, labels))

    for sha in shas:
        chunk.append(sha)
        if len(chunk) >= 500:
            proc.stdin.write(("\n".join(chunk) + "\n").encode("ascii"))
            proc.stdin.flush()
            read_chunk(chunk)
            chunk = []
    if chunk:
        proc.stdin.write(("\n".join(chunk) + "\n").encode("ascii"))
        proc.stdin.flush()
        read_chunk(chunk)
    proc.stdin.close()
    proc.stdout.read()
    proc.wait()
    return hits


def main(argv=None):
    ap = argparse.ArgumentParser(prog="check_history_traces.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--fresh", action="store_true",
                    help="read the blobs again, even the ones already scanned")
    ap.add_argument("--record", action="store_true",
                    help="record the traces found as the known ones and pass")
    args = ap.parse_args(argv)
    repo = os.path.abspath(os.path.expanduser(args.corpus_root))
    cache_dir = os.path.join(HERE, "runs", "history-scan")
    os.makedirs(cache_dir, exist_ok=True)
    cache = os.path.join(cache_dir, "scanned.txt")
    seen = set()
    if os.path.exists(cache) and not args.fresh:
        with open(cache, encoding="utf-8") as fh:
            seen = set(line.strip() for line in fh if line.strip())
    rows = object_list(repo)
    todo = [(sha, path) for sha, path in rows if sha not in seen]
    hits = scan_blobs(repo, [sha for sha, _path in todo])
    paths = dict((sha, path) for sha, path in todo)
    hit_shas = [sha for sha, _labels in hits]
    known = os.path.join(cache_dir, "known-traces.txt")
    recorded = set()
    if os.path.exists(known):
        with open(known, encoding="utf-8") as fh:
            recorded = set(line.strip().split(" ", 1)[0] for line in fh
                             if line.strip())
    new_hits = [sha for sha in hit_shas if sha not in recorded]
    for sha, labels in hits:
        mark = "known" if sha in recorded else "NEW"
        print("%-5s %s  %s  %s" % (mark, sha[:12], paths.get(sha, ""),
                             ", ".join(labels)))
    message_hits = []
    for chunk in commit_messages(repo):
        if chunk and which(chunk.encode("utf-8", "replace")):
            message_hits.append(chunk.strip().splitlines()[0][:80])
    for line in message_hits:
        print("commit message: %s" % line)
    with open(cache, "a", encoding="utf-8") as fh:
        for sha, _path in todo:
            fh.write(sha + "\n")
    if args.record and hits:
        with open(known, "a", encoding="utf-8") as fh:
            for sha in hit_shas:
                fh.write("%s %s\n" % (sha, paths.get(sha, "")))
        print("recorded %d traces as the known ones" % len(hit_shas))
    print("blobs: %d | scanned now: %d | already scanned: %d | traces: %d new, %d known"
          % (len(rows), len(todo), len(rows) - len(todo), len(new_hits),
             len(hit_shas) - len(new_hits)))
    if new_hits or message_hits:
        print("FAILED: the history carries a trace of the copy that is not recorded")
        return 1
    print("the history carries no new trace of the copy")
    return 0


if __name__ == "__main__":
    sys.exit(main())