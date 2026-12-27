#!/usr/bin/env python3
"""sfz_lint.py - static checks for an SFZ instrument before a test render (Python 3.10+, standard library only).

  sfz_lint.py INSTRUMENT.sfz [--keys LO-HI] [--json OUT]

Checks every <region> after <control>/<global>/<master>/<group> inheritance:
  ERROR  sample file missing, or not under the instrument folder
  ERROR  key or velocity out of 0-127, or lo above hi; unparseable note names
  ERROR  seq_position above seq_length, or a round-robin set missing a position
  ERROR  loop_start/loop_end outside the sample or end not after start (WAV samples)
  ERROR  two regions answer the same key, velocity and trigger with nothing to tell them apart
         (seq_position, lorand/hirand, a keyswitch, or a CC range)
  WARN   loop points given without loop_mode; #include/#define not expanded; unknown header
  WARN   with --keys LO-HI: keys in that range with no region at some velocity

Exit status: 0 no errors, 1 errors found, 2 usage or I/O error.
"""
from __future__ import annotations

import argparse
import json
import re
import struct
import sys
from pathlib import Path

NOTE_RE = re.compile(r"^([a-gA-G])([#b]?)(-?\d+)$")
NOTE_BASE = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}
HEADERS = {"control", "global", "master", "group", "region", "curve", "effect", "midi", "sample"}
LEVELS = ("global", "master", "group")
TELL_APART = ("lorand", "hirand", "sw_last", "sw_lokey", "sw_hikey", "sw_down", "sw_up", "sw_previous")


class UsageError(Exception):
    pass


def note_number(value: str) -> int:
    """MIDI note from a number or a name (c4 = 60, the SFZ convention)."""
    value = value.strip()
    if re.fullmatch(r"-?\d+", value):
        return int(value)
    m = NOTE_RE.match(value)
    if not m:
        raise ValueError(value)
    n = NOTE_BASE[m.group(1).lower()] + {"#": 1, "b": -1, "": 0}[m.group(2)]
    return n + (int(m.group(3)) + 1) * 12


def strip_comments(text: str) -> str:
    text = re.sub(r"/\*.*?\*/", " ", text, flags=re.S)
    return re.sub(r"//[^\n]*", "", text)


def parse(text: str) -> tuple[list[tuple[str, dict[str, str], int]], list[str]]:
    """Return ([(header, opcodes, line)], warnings). Values run to the next opcode or header."""
    warnings: list[str] = []
    out: list[tuple[str, dict[str, str], int]] = []
    current: tuple[str, dict[str, str], int] | None = None
    for lineno, line in enumerate(strip_comments(text).splitlines(), 1):
        if line.strip().startswith("#"):
            warnings.append(f"line {lineno}: `{line.strip().split()[0]}` is not expanded by this linter; check the expanded file")
            continue
        for token in re.split(r"(<[^>]*>)", line):
            if not token.strip():
                continue
            if token.startswith("<") and token.endswith(">"):
                name = token[1:-1].strip().lower()
                if name not in HEADERS:
                    warnings.append(f"line {lineno}: unknown header <{name}>")
                current = (name, {}, lineno)
                out.append(current)
                continue
            if current is None:
                current = ("global", {}, lineno)
                out.append(current)
            for m in re.finditer(r"([A-Za-z0-9_]+)=(.*?)(?=\s+[A-Za-z0-9_]+=|$)", token.strip()):
                current[1][m.group(1).lower()] = m.group(2).strip()
    return out, warnings


def wav_frames(path: Path) -> int | None:
    try:
        data = path.read_bytes()
    except OSError:
        return None
    if data[:4] not in (b"RIFF", b"RF64") or data[8:12] != b"WAVE":
        return None
    pos, align, size_data = 12, None, None
    while pos + 8 <= len(data):
        cid = data[pos:pos + 4]
        size = struct.unpack("<I", data[pos + 4:pos + 8])[0]
        if cid == b"fmt ":
            align = struct.unpack("<H", data[pos + 20:pos + 22])[0]
        elif cid == b"data":
            size_data = min(size, len(data) - pos - 8)
        pos += 8 + size + (size & 1)
    return size_data // align if align and size_data is not None else None


def regions(entries: list[tuple[str, dict[str, str], int]]) -> tuple[dict[str, str], list[tuple[dict[str, str], int]]]:
    control: dict[str, str] = {}
    scope = {lvl: {} for lvl in LEVELS}
    found = []
    for header, ops, line in entries:
        if header == "control":
            control.update(ops)
        elif header in LEVELS:
            scope[header] = dict(ops)
            for lower in LEVELS[LEVELS.index(header) + 1:]:
                scope[lower] = {}
        elif header == "region":
            merged: dict[str, str] = {}
            for lvl in LEVELS:
                merged.update(scope[lvl])
            merged.update(ops)
            found.append((merged, line))
    return control, found


def lint(sfz: Path, keys: tuple[int, int] | None) -> dict:
    try:
        text = sfz.read_text(encoding="utf-8-sig", errors="replace")
    except OSError as exc:
        raise UsageError(f"{sfz}: cannot read ({exc.strerror})") from None
    entries, warnings = parse(text)
    control, regs = regions(entries)
    errors: list[str] = []
    root = sfz.parent.resolve()
    default_path = control.get("default_path", "").replace("\\", "/")
    cells: dict[tuple, list[tuple[int, str]]] = {}
    rr_sets: dict[tuple, set[int]] = {}
    covered: set[tuple[int, int]] = set()
    if not regs:
        errors.append("no <region> found")
    for ops, line in regs:
        where = f"region at line {line}"
        sample = ops.get("sample", "").replace("\\", "/")
        if not sample:
            errors.append(f"{where}: no sample=")
            continue
        where = f"{where} ({sample})"
        frames = None
        if not sample.startswith("*"):
            path = (root / default_path / sample).resolve()
            if not path.is_relative_to(root):
                errors.append(f"{where}: sample resolves outside the instrument folder")
            elif not path.is_file():
                errors.append(f"{where}: sample file not found at {path.relative_to(root)}")
            elif path.suffix.lower() == ".wav":
                frames = wav_frames(path)
        try:
            if "key" in ops:
                lo = hi = note_number(ops["key"])
            else:
                lo = note_number(ops.get("lokey", "0"))
                hi = note_number(ops.get("hikey", "127"))
            lovel, hivel = int(ops.get("lovel", "0")), int(ops.get("hivel", "127"))
        except ValueError as exc:
            errors.append(f"{where}: unparseable key or velocity ({exc})")
            continue
        for label, a, b in (("key", lo, hi), ("velocity", lovel, hivel)):
            if not (0 <= a <= 127 and 0 <= b <= 127) or a > b:
                errors.append(f"{where}: {label} range {a}-{b} is outside 0-127 or reversed")
        try:
            seq_len, seq_pos = int(ops.get("seq_length", "1")), int(ops.get("seq_position", "1"))
        except ValueError:
            errors.append(f"{where}: seq_length/seq_position must be integers")
            continue
        if not 1 <= seq_pos <= seq_len:
            errors.append(f"{where}: seq_position {seq_pos} is outside 1..seq_length {seq_len}")
        start, end = ops.get("loop_start", ops.get("loopstart")), ops.get("loop_end", ops.get("loopend"))
        if start is not None or end is not None:
            if "loop_mode" not in ops and "loopmode" not in ops:
                warnings.append(f"{where}: loop points without loop_mode; most players then use the file's own loop setting")
            try:
                s, e = int(start or 0), int(end) if end is not None else None
            except ValueError:
                errors.append(f"{where}: loop points must be integers")
                s, e = 0, None
            if s < 0 or (e is not None and e < 0):
                errors.append(f"{where}: loop point before the sample start (negative)")
            if e is not None and e <= s:
                errors.append(f"{where}: loop_end {e} is not after loop_start {s}")
            if frames is not None and ((e is not None and e >= frames) or s >= frames):
                errors.append(f"{where}: loop point beyond the sample's last frame ({frames - 1})")
        trigger = ops.get("trigger", "attack")
        extra = tuple((k, ops[k]) for k in TELL_APART if k in ops) + tuple(
            sorted((k, v) for k, v in ops.items() if k.startswith(("locc", "hicc", "on_locc", "on_hicc"))))
        if seq_len > 1:
            rr_sets.setdefault((lo, hi, lovel, hivel, trigger, seq_len, extra), set()).add(seq_pos)
        for key in range(max(lo, 0), min(hi, 127) + 1):
            if trigger == "attack":
                for vel in range(max(lovel, 1), min(hivel, 127) + 1):
                    covered.add((key, vel))
            cells.setdefault((key, trigger, seq_len, seq_pos, extra), []).append((line, f"{lovel}-{hivel}"))
    for (lo, hi, lovel, hivel, trigger, seq_len, _), seen in sorted(rr_sets.items(), key=lambda kv: kv[0][:6]):
        missing = sorted(set(range(1, seq_len + 1)) - seen)
        if missing:
            errors.append(f"keys {lo}-{hi} vel {lovel}-{hivel} ({trigger}): round robin of {seq_len} lacks seq_position {missing}")
    reported: set[tuple[int, ...]] = set()
    for (key, trigger, *_), hits in cells.items():
        if len(hits) < 2:
            continue
        spans = [tuple(int(v) for v in vr.split("-")) for _, vr in hits]
        for i in range(len(hits)):
            for j in range(i + 1, len(hits)):
                (a1, b1), (a2, b2) = spans[i], spans[j]
                pair = (hits[i][0], hits[j][0])
                if a1 <= b2 and a2 <= b1 and pair not in reported:
                    reported.add(pair)
                    errors.append(f"regions at lines {pair[0]} and {pair[1]} both answer key {key} ({trigger}) at "
                                  f"overlapping velocities with nothing to tell them apart (add seq_position, lorand/hirand "
                                  f"or split the velocity range)")
    if keys:
        holes = [k for k in range(keys[0], keys[1] + 1) if any((k, v) not in covered for v in range(1, 128))]
        if holes:
            warnings.append(f"--keys {keys[0]}-{keys[1]}: {len(holes)} keys lack a region at some velocity (first: {holes[:8]})")
    return {"sfz": str(sfz), "regions": len(regs), "errors": errors, "warnings": warnings, "ok": not errors}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0], formatter_class=argparse.RawDescriptionHelpFormatter,
                                epilog=__doc__.split("\n", 1)[1])
    p.add_argument("sfz")
    p.add_argument("--keys", help="playable range that must be fully covered, e.g. 21-108 or a0-c8")
    p.add_argument("--json", help="write the findings here")
    a = p.parse_args(argv)
    try:
        keys = None
        if a.keys:
            lo, _, hi = a.keys.partition("-") if not a.keys.startswith("-") else ("", "", "")
            try:
                keys = (note_number(lo), note_number(hi))
            except ValueError:
                raise UsageError(f"--keys {a.keys!r}: use LO-HI as numbers or note names") from None
        res = lint(Path(a.sfz), keys)
    except UsageError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    for e in res["errors"]:
        print(f"ERROR: {e}")
    for w in res["warnings"]:
        print(f"WARN: {w}")
    print(f"{res['regions']} regions, {len(res['errors'])} errors, {len(res['warnings'])} warnings")
    if a.json:
        Path(a.json).write_text(json.dumps(res, indent=2) + "\n", encoding="utf-8")
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
