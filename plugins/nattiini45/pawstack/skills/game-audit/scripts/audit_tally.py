#!/usr/bin/env python3
# Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853,
# plugins/z-stack/skills/game-audit/scripts/tally.py. Licence notice: NOTICE.md in this skill's folder.
"""Count and validate the status column of a GAME-AUDIT.md.

Reads every table row shaped `| term | status | evidence | opportunity |` under `## <section>`
headings, counts HAVE / HAVE (off) / PARTIAL / MISSING / N/A (and "+ bug"), and fails loudly
instead of guessing:

  exit 1  a row whose status is not one of the allowed values
  exit 1  a graded row (not N/A) with an empty evidence cell
  exit 1  no graded rows at all (an audit that checked nothing)
  exit 1  the same term graded twice (rows are never counted twice)
  exit 1  with --require-all: a vocabulary term missing from an audited section, or an audited section
          whose heading matches no glossary section (a renamed heading would skip the check); a heading
          differing only in punctuation or case ("Sky air and water") still checks the glossary section
  exit 2  edited totals or malformed totals markers; the file is not touched

The vocabulary defaults to the sibling game-terms glossary (../../game-terms/references/glossary.md from this
script); --vocab PATH overrides, --no-vocab skips. Skipped terms and unknown headings warn unless --require-all.
--write puts the totals between two marker lines and replaces only that region on later runs, leaving every
byte outside it untouched; the first write appends the region at the end. Rows inside the region are ignored.

Usage: python3 audit_tally.py GAME-AUDIT.md [--vocab glossary.md | --no-vocab] [--require-all] [--write] [--json]
Python 3.8+ standard library only.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

BUCKETS = ("HAVE", "PARTIAL", "MISSING", "N/A")
STATUS_RE = re.compile(r"^(HAVE \(OFF\)|HAVE|PARTIAL|MISSING|N/A)(\s*\+\s*BUG)?$")
TERM_LINE_RE = re.compile(r"^- \*\*(.+?)\*\*:")
DEFAULT_VOCAB = Path(__file__).resolve().parent.parent.parent / "game-terms" / "references" / "glossary.md"
START = "<!-- audit_tally:totals:start sha256="
END = "<!-- audit_tally:totals:end -->"


class MarkerError(Exception):
    pass


def start_marker(body: str) -> str:
    digest = hashlib.sha256(body.replace("\r\n", "\n").encode("utf-8")).hexdigest()
    return f"{START}{digest} -->"


def totals_region(text: str):
    """Return the character range of an intact generated block, or None when absent."""
    lines = text.splitlines(keepends=True)
    markers = [i for i, line in enumerate(lines) if line.lstrip().startswith("<!-- audit_tally:totals:")]
    if not markers:
        return None
    if len(markers) != 2 or lines[markers[1]].rstrip("\r\n") != END:
        raise MarkerError("totals markers are malformed; restore the pair before rerunning")
    start, end = markers
    if lines[start].rstrip("\r\n") != start_marker("".join(lines[start + 1:end])):
        raise MarkerError("totals markers or content changed; move notes outside the block and restore or remove it")
    return len("".join(lines[:start])), len("".join(lines[:end + 1]))


def norm(text: str) -> str:
    text = re.sub(r"[*_`]", "", text).strip().lower()
    return re.sub(r"\s+", " ", text)


def heading_key(text: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text.lower()).split())


def term_keys(term: str) -> set:
    """A term matches its full name or any ' / ' alternative, with or without a bracketed part."""
    full = norm(term)
    keys = {full, re.sub(r"\s*\(.*?\)", "", full).strip()}
    for part in full.split(" / "):
        keys.add(part.strip())
        keys.add(re.sub(r"\s*\(.*?\)", "", part).strip())
    return {k for k in keys if k}


def split_row(line: str) -> list:
    return [c.strip() for c in line.strip()[1:].rstrip("|").split("|")]


def parse_audit(text: str, vocab: dict) -> dict:
    canonical = {(heading_key(sec), key): norm(term)
                 for sec, names in vocab.items() for term in names for key in term_keys(term)}
    counts = {b: 0 for b in BUCKETS}
    bugs = off = 0
    sections: dict = {}
    terms: dict = {}
    errors: list = []
    section = None
    in_status_table = False
    in_region = False
    seen: dict = {}
    for lineno, line in enumerate(text.splitlines(), 1):
        if line.startswith(START):
            in_region = True
            continue
        if line == END:
            in_region, section, in_status_table = False, None, False
            continue
        if in_region:
            continue
        if line.startswith("## "):
            section = line[3:].strip()
            in_status_table = False
            continue
        if not line.lstrip().startswith("|"):
            in_status_table = False
            continue
        cells = split_row(line)
        if len(cells) >= 2 and norm(cells[0]) == "term" and norm(cells[1]) == "status":
            in_status_table = True
            continue
        if not in_status_table or all(set(c) <= set("-: ") for c in cells):
            continue
        raw_status = cells[1] if len(cells) > 1 else ""
        status = re.sub(r"\s+", " ", raw_status.strip().strip("*").upper())
        m = STATUS_RE.match(status)
        if not m:
            errors.append(f"line {lineno}: unknown status {raw_status!r} for {cells[0]!r}")
            continue
        key = norm(cells[0])
        if not key:
            errors.append(f"line {lineno}: empty term; name the term being graded")
            continue
        sec = section or "(no section)"
        key = canonical.get((heading_key(sec), key), key)
        if key in seen:
            errors.append(f"line {lineno}: {cells[0]!r} graded twice (first at line {seen[key]}); keep one row per term")
            continue
        seen[key] = lineno
        bucket = "HAVE" if m.group(1).startswith("HAVE") else m.group(1)
        counts[bucket] += 1
        sections.setdefault(sec, {b: 0 for b in BUCKETS})[bucket] += 1
        terms.setdefault(sec, []).append(key)
        if m.group(1) == "HAVE (OFF)":
            off += 1
        if m.group(2):
            bugs += 1
        evidence = cells[2] if len(cells) > 2 else ""
        if bucket != "N/A" and not evidence.strip(" -"):
            errors.append(f"line {lineno}: {cells[0]!r} is {bucket} with no evidence (cite file:line, a flag, or 'none found')")
    if sum(counts.values()) == 0:
        errors.append("no graded rows found: expected tables with a '| term | status | ...' header under '## <section>' headings")
    return {"counts": counts, "bugs": bugs, "have_off": off, "sections": sections, "terms": terms, "errors": errors}


def parse_vocab(text: str) -> dict:
    vocab: dict = {}
    section = None
    for line in text.splitlines():
        if line.startswith("## "):
            section = line[3:].strip()
            continue
        m = TERM_LINE_RE.match(line)
        if m and section:
            vocab.setdefault(section, []).append(m.group(1))
    return vocab


def unknown_sections(audit: dict, vocab: dict) -> list:
    known = {heading_key(s) for s in vocab}
    return [sec for sec in audit["terms"] if heading_key(sec) not in known]


def missing_terms(audit: dict, vocab: dict) -> dict:
    out: dict = {}
    by_key: dict = {}
    for sec, rows in audit["terms"].items():
        by_key.setdefault(heading_key(sec), []).extend(rows)
    for vsec, vterms in vocab.items():
        rows = by_key.get(heading_key(vsec))
        if rows is None:
            continue
        have = set(rows)
        gaps = [t for t in vterms if norm(t) not in have]
        if gaps:
            out[vsec] = gaps
    return out


def totals_md(audit: dict) -> str:
    c = audit["counts"]
    lines = [
        "## Totals",
        "",
        "| status | terms |",
        "|---|---|",
        f"| HAVE (of which {audit['have_off']} behind a switch that is off) | {c['HAVE']} |",
        f"| PARTIAL | {c['PARTIAL']} |",
        f"| MISSING | {c['MISSING']} |",
        f"| N/A for this game | {c['N/A']} |",
        f"| **total** | **{sum(c.values())}** |",
        "",
        f"Bugs found while auditing: {audit['bugs']}.",
        "",
        "| section | HAVE | PARTIAL | MISSING | N/A |",
        "|---|---|---|---|---|",
    ]
    for name, s in audit["sections"].items():
        lines.append(f"| {name} | {s['HAVE']} | {s['PARTIAL']} | {s['MISSING']} | {s['N/A']} |")
    body = "\n".join(lines) + "\n"
    return f"{start_marker(body)}\n{body}{END}\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Count and validate a GAME-AUDIT.md status column.")
    ap.add_argument("audit", help="Path to GAME-AUDIT.md")
    ap.add_argument("--vocab", default=str(DEFAULT_VOCAB), help="Glossary listing the terms per section (default: the sibling game-terms glossary)")
    ap.add_argument("--no-vocab", action="store_true", help="Skip the skipped-term check")
    ap.add_argument("--require-all", action="store_true", help="Exit 1 when an audited section skips a vocabulary term")
    ap.add_argument("--write", action="store_true", help="Replace or append the ## Totals section in the audit file")
    ap.add_argument("--json", action="store_true", help="Print JSON instead of the Markdown totals")
    args = ap.parse_args(argv)

    path = Path(args.audit)
    if not path.is_file():
        print(f"ERROR: audit file not found: {path}", file=sys.stderr)
        return 2
    raw = path.read_bytes()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        print(f"ERROR: {path} is not UTF-8 ({exc.reason})", file=sys.stderr)
        return 2
    try:
        region = totals_region(text)
    except MarkerError as exc:
        print(f"ERROR: {path}: {exc}", file=sys.stderr)
        return 2
    vocab: dict = {}
    if not args.no_vocab:
        vpath = Path(args.vocab)
        if not vpath.is_file():
            print(f"ERROR: vocabulary file not found: {vpath} (install the game-terms skill, pass --vocab, or --no-vocab)", file=sys.stderr)
            return 2
        vocab = parse_vocab(vpath.read_text(encoding="utf-8"))
    audit = parse_audit(text, vocab)
    gaps = missing_terms(audit, vocab)
    unknown = [] if args.no_vocab else unknown_sections(audit, vocab)

    if args.json:
        payload = {k: audit[k] for k in ("counts", "bugs", "have_off", "sections", "errors")}
        payload["skipped_vocabulary_terms"] = gaps
        payload["unknown_sections"] = unknown
        print(json.dumps(payload, indent=2))
    else:
        print(totals_md(audit))
    level = "ERROR" if args.require_all else "WARN"
    for sec, missing in gaps.items():
        print(f"{level}: {sec}: {len(missing)} vocabulary term(s) not graded: {', '.join(missing)}", file=sys.stderr)
    for sec in unknown:
        print(f"{level}: {sec}: not a glossary section, so its skipped terms were not checked; use the glossary heading", file=sys.stderr)
    for err in audit["errors"]:
        print(f"ERROR: {err}", file=sys.stderr)

    failed = bool(audit["errors"]) or (args.require_all and bool(gaps or unknown))
    if args.write and not failed:
        block = totals_md(audit).encode("utf-8")
        if region is None:
            sep = b"" if not raw else (b"\n" if raw.endswith(b"\n") else b"\n\n")
            out = raw + sep + block
        else:
            start = len(text[:region[0]].encode("utf-8"))
            end = len(text[:region[1]].encode("utf-8"))
            if not raw[end - 1:end] == b"\n":
                block = block.rstrip(b"\n")
            out = raw[:start] + block + raw[end:]
        path.write_bytes(out)
    elif args.write:
        print("ERROR: totals not written; fix the errors above first", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
