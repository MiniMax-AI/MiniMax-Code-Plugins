#!/usr/bin/env python3
"""Append-only decisions.tsv logger with formula-injection neutralization.

Zero external dependencies (Python 3.10+ stdlib only).
Adapted from pstack skills/show-me-your-work (MIT).
"""

from __future__ import annotations

import argparse
import datetime
import re
import sys
from pathlib import Path

HEADER = ("ts", "phase", "decision", "why", "evidence", "result")
FORMULA_PREFIXES = ("=", "+", "-", "@")
ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")


def sanitize_cell(value: str) -> str:
    """Strip tabs/newlines and prefix spreadsheet formula characters with a single quote."""
    cleaned = value.replace("\t", " ").replace("\r", " ").replace("\n", " ").strip()
    if cleaned.startswith(FORMULA_PREFIXES):
        cleaned = "'" + cleaned
    return cleaned


def utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ensure_header(log_path: Path) -> None:
    if not log_path.exists() or log_path.stat().st_size == 0:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        with open(log_path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write("\t".join(HEADER) + "\n")


def append_row(log_path: Path, phase: str, decision: str, why: str, evidence: str, result: str, ts: str | None = None) -> str:
    ensure_header(log_path)
    row = [
        sanitize_cell(ts or utc_now()),
        sanitize_cell(phase),
        sanitize_cell(decision),
        sanitize_cell(why),
        sanitize_cell(evidence),
        sanitize_cell(result),
    ]
    line = "\t".join(row) + "\n"
    with open(log_path, "a", encoding="utf-8", newline="\n") as fh:
        fh.write(line)
    return line


def audit_log(log_path: Path) -> list[str]:
    issues: list[str] = []
    if not log_path.is_file():
        return [f"Missing log file: {log_path}"]
    lines = log_path.read_text(encoding="utf-8-sig").replace("\r\n", "\n").splitlines()
    if not lines:
        return ["Empty log file (missing header)"]
    if tuple(lines[0].split("\t")) != HEADER:
        issues.append(f"Line 1: invalid header {lines[0]!r} (expected {chr(9).join(HEADER)!r})")
    for idx, line in enumerate(lines[1:], start=2):
        cols = line.split("\t")
        if len(cols) != len(HEADER):
            issues.append(f"Line {idx}: expected {len(HEADER)} columns, got {len(cols)}")
            continue
        if not ISO_RE.match(cols[0]):
            issues.append(f"Line {idx}: non-ISO8601 UTC timestamp {cols[0]!r}")
        for name, val in zip(HEADER[1:], cols[1:]):
            if val.startswith(FORMULA_PREFIXES):
                issues.append(f"Line {idx} ({name}): unescaped formula prefix {val[:16]!r}")
    return issues


def show_log(log_path: Path) -> int:
    if not log_path.is_file():
        print(f"ERROR: file not found: {log_path}", file=sys.stderr)
        return 1
    rows = [l.split("\t") for l in log_path.read_text(encoding="utf-8-sig").replace("\r\n", "\n").splitlines() if l]
    if not rows:
        return 0
    widths = [max(len(r[i]) if i < len(r) else 0 for r in rows) for i in range(len(HEADER))]
    for r in rows:
        padded = [((r[i] if i < len(r) else "").ljust(widths[i])) for i in range(len(HEADER))]
        print("  ".join(padded).rstrip())
    return 0


_VALUE_FLAGS = frozenset({"--phase", "--decision", "--why", "--evidence", "--result", "--ts", "--run-id", "--prior-range"})
_ALL_FLAGS = _VALUE_FLAGS | {"-h", "--help"}


def _normalize_flag_values(argv: list[str]) -> list[str]:
    """Allow values beginning with '-' (e.g. `--why -minus`) without argparse mistaking them for flags."""
    out: list[str] = []
    i = 0
    while i < len(argv):
        tok = argv[i]
        if tok in _VALUE_FLAGS and i + 1 < len(argv) and argv[i + 1].startswith("-") and argv[i + 1] not in _ALL_FLAGS:
            out.append(f"{tok}={argv[i + 1]}")
            i += 2
        else:
            out.append(tok)
            i += 1
    return out


def main(argv: list[str] | None = None) -> int:
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    parser = argparse.ArgumentParser(description="Append-only decisions.tsv trail logger (UTF-8 LF, formula-safe).")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_init = sub.add_parser("init", help="Create a clean decisions.tsv with header if absent")
    p_init.add_argument("logfile")

    p_log = sub.add_parser("log", help="Append one sanitized decision row")
    p_log.add_argument("logfile")
    p_log.add_argument("--phase", required=True)
    p_log.add_argument("--decision", required=True)
    p_log.add_argument("--why", required=True)
    p_log.add_argument("--evidence", required=True)
    p_log.add_argument("--result", required=True)
    p_log.add_argument("--ts", default=None)

    p_start = sub.add_parser("start", help="Append a run-boundary `start` row for a resumed/new agent run")
    p_start.add_argument("logfile")
    p_start.add_argument("--run-id", required=True, help="Identifier for the new agent run")
    p_start.add_argument("--prior-range", default="none", help="Timestamp range of prior rows not written by this run")

    p_audit = sub.add_parser("audit", help="Verify header, columns, timestamps, and formula safety")
    p_audit.add_argument("logfile")

    p_show = sub.add_parser("show", help="Pretty-print the TSV table")
    p_show.add_argument("logfile")

    args = parser.parse_args(_normalize_flag_values(raw_argv))
    log_path = Path(args.logfile)

    if args.cmd == "init":
        ensure_header(log_path)
        print(f"initialized: {log_path}")
        return 0
    if args.cmd == "log":
        line = append_row(log_path, args.phase, args.decision, args.why, args.evidence, args.result, ts=args.ts)
        print(line, end="")
        return 0
    if args.cmd == "start":
        line = append_row(
            log_path,
            phase="start",
            decision=f"new run boundary (prior rows: {args.prior_range})",
            why="mark stretch ownership for transcript audit",
            evidence=args.run_id,
            result="started",
        )
        print(line, end="")
        return 0
    if args.cmd == "audit":
        issues = audit_log(log_path)
        if issues:
            for item in issues:
                print(f"FAIL: {item}", file=sys.stderr)
            return 1
        print(f"audit PASS: {log_path}")
        return 0
    if args.cmd == "show":
        return show_log(log_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
