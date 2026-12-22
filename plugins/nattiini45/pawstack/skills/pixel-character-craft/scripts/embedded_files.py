#!/usr/bin/env python3
"""Unpack and verify source files embedded in this skill's Markdown references.

pawstack ships only Markdown and Python beside a skill, so engine files (shaders, GDScript,
HTML, JavaScript) live in references as fenced blocks, each preceded by a marker line:

    <!-- embedded-file: shaders/water.gdshader sha256=<64 hex> -->

The block body plus a final newline must hash to the marker's sha256.

  python3 scripts/embedded_files.py list references/engine-adapters.md
  python3 scripts/embedded_files.py check references/*.md
  python3 scripts/embedded_files.py extract references/engine-adapters.md --out <dir> [--only <path>] [--force]
  python3 scripts/embedded_files.py embed <file> --as <path> [--lang glsl]

Exit 0 when every block verifies, 1 on a hash mismatch, a missing or refused file or no
blocks at all, 2 on bad arguments, unsafe paths or a malformed block. Stdlib only.
"""
from __future__ import annotations

import argparse
import hashlib
import re
import sys
from pathlib import Path, PurePosixPath

MARKER = re.compile(r"^<!-- embedded-file: (\S+) sha256=([0-9a-f]{64}) -->$")
FENCE = re.compile(r"^(`{3,})([\w+-]*)$")


class BlockError(Exception):
    pass


def safe_rel(rel: str) -> str:
    p = PurePosixPath(rel)
    if "\\" in rel or p.is_absolute() or not p.parts or any(part in ("", ".", "..") for part in p.parts) or ":" in rel:
        raise BlockError(f"unsafe embedded path {rel!r}")
    return p.as_posix()


def parse(md: Path) -> list[tuple[str, str, str, int]]:
    lines = md.read_text(encoding="utf-8").split("\n")
    out = []
    i = 0
    while i < len(lines):
        m = MARKER.match(lines[i])
        if not m:
            i += 1
            continue
        rel, digest, start = safe_rel(m.group(1)), m.group(2), i + 1
        if start >= len(lines) or not FENCE.match(lines[start]):
            raise BlockError(f"{md}:{start}: marker for {rel} is not followed by a code fence")
        fence = FENCE.match(lines[start]).group(1)
        end = start + 1
        while end < len(lines) and lines[end] != fence:
            end += 1
        if end >= len(lines):
            raise BlockError(f"{md}:{start + 1}: unterminated block for {rel}")
        out.append((rel, digest, "\n".join(lines[start + 1:end]) + "\n", start + 1))
        i = end + 1
    return out


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def collect(paths: list[str]) -> list[tuple[Path, str, str, str, int]]:
    blocks = []
    seen: dict[str, Path] = {}
    for name in paths:
        md = Path(name)
        if not md.is_file():
            raise BlockError(f"{md}: not a file")
        for rel, digest, body, line in parse(md):
            if rel in seen:
                raise BlockError(f"{md}:{line}: {rel} is also embedded in {seen[rel]}")
            seen[rel] = md
            blocks.append((md, rel, digest, body, line))
    return blocks


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    for cmd in ("list", "check", "extract"):
        p = sub.add_parser(cmd)
        p.add_argument("markdown", nargs="+")
        if cmd == "extract":
            p.add_argument("--out", required=True)
            p.add_argument("--only", action="append", default=[])
            p.add_argument("--force", action="store_true")
    p = sub.add_parser("embed")
    p.add_argument("file")
    p.add_argument("--as", dest="rel", required=True)
    p.add_argument("--lang", default="")
    args = ap.parse_args(argv)
    try:
        if args.cmd == "embed":
            body = Path(args.file).read_text(encoding="utf-8").replace("\r\n", "\n")
            body = body if body.endswith("\n") else body + "\n"
            longest = max((len(r) for r in re.findall(r"`+", body)), default=0)
            fence = "`" * max(3, longest + 1)
            print(f"<!-- embedded-file: {safe_rel(args.rel)} sha256={sha(body)} -->\n{fence}{args.lang}\n{body}{fence}")
            return 0
        blocks = collect(args.markdown)
    except BlockError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    if not blocks:
        print("FAIL: no embedded files found", file=sys.stderr)
        return 1
    bad = [(md, rel, line) for md, rel, digest, body, line in blocks if sha(body) != digest]
    for md, rel, line in bad:
        print(f"FAIL: {md}:{line}: {rel} does not match its sha256", file=sys.stderr)
    if args.cmd == "list":
        for md, rel, digest, body, line in blocks:
            print(f"{rel}\t{len(body.encode('utf-8'))} B\t{md}:{line}")
        return 1 if bad else 0
    if args.cmd == "check":
        if not bad:
            print(f"OK: {len(blocks)} embedded files verified")
        return 1 if bad else 0
    wanted = set(args.only)
    unknown = wanted - {rel for _, rel, _, _, _ in blocks}
    if unknown:
        print(f"FAIL: not embedded: {', '.join(sorted(unknown))}", file=sys.stderr)
        return 1
    if bad:
        return 1
    out = Path(args.out)
    status = 0
    for md, rel, digest, body, line in blocks:
        if wanted and rel not in wanted:
            continue
        dest = out / rel
        if dest.exists() and dest.read_text(encoding="utf-8") != body and not args.force:
            print(f"FAIL: {dest} exists with other content (pass --force to replace)", file=sys.stderr)
            status = 1
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(body, encoding="utf-8", newline="\n")
        print(f"WROTE {dest}")
    return status


if __name__ == "__main__":
    sys.exit(main())
