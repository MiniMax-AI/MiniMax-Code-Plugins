#!/usr/bin/env python3
"""Check an SFX action map before any sound is chosen or generated. Stdlib only.

  action_map.py MAP.json [--cuts 2.0,6.4] [--fps 30]

MAP.json: {"duration": 10.0, "bed": "setting, materials, ambience",
           "segments": [{"start": 0, "end": 2, "sound": "source + material + action", "hero": true}, ...]}
A beat meant to stay quiet is {"start": .., "end": .., "silent": true}.
Fails: first segment not at 0, gaps or overlaps, an end past the picture, an empty or over-long
description, level or hype words in place of a source, more than two hero beats, a picture cut
inside a segment. Exit 0 pass, 1 fail, 2 bad input. Prints one JSON verdict.
Adapted from sonilo-skills (MIT): the action-map rules; the code is pawstack's. Licence notice: NOTICE.md beside this skill's SKILL.md.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path

EPS = 1e-9
MIX_WORDS = re.compile(r"\b(loud(?:er)?|quiet(?:er)?|punchy|epic|exciting|awesome|cinematic|dramatic|powerful|intense|"
                       r"amazing|cool|nice|satisfying|impactful|mixed|boosted|volume)\b", re.I)
TWO_EVENTS = re.compile(r"\b(and then|then|followed by|after that|afterwards)\b", re.I)


class BadInput(Exception):
    pass


def num(obj: dict, key: str, where: str) -> float:
    v = obj.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise BadInput(f"{where}: '{key}' must be a number >= 0")
    try:
        f = float(v)
    except OverflowError:
        raise BadInput(f"{where}: '{key}' is too large to be a finite time") from None
    if not math.isfinite(f) or f < 0:
        raise BadInput(f"{where}: '{key}' must be a finite number >= 0")
    return f


def fmt_s(v: float) -> str:
    """Round-trip timestamp formatting so distinct floats never render identically."""
    if v == 0:
        return "0"
    return str(int(v)) if v.is_integer() and abs(v) < 1e16 else repr(v)


def check(data: dict, cuts: list[float], fps: float) -> dict:
    if not isinstance(data, dict):
        raise BadInput("expected a JSON object")
    duration = num(data, "duration", "map")
    segs = data.get("segments")
    if duration <= 0 or not isinstance(segs, list) or not segs:
        raise BadInput("map needs duration > 0 and a non-empty 'segments' list")
    if not isinstance(data.get("bed"), str) or not data["bed"].strip():
        raise BadInput("map needs a 'bed' line: setting, materials and ambience under every beat")
    fails, warns = [], []
    prev_end = 0.0
    heroes = 0
    for i, s in enumerate(segs):
        where = f"segment {i}"
        if not isinstance(s, dict):
            raise BadInput(f"{where}: expected an object")
        start, end = num(s, "start", where), num(s, "end", where)
        if i == 0 and abs(start) > EPS:
            fails.append(f"{where} starts at {fmt_s(start)} s; the map starts at 0")
        elif i and start > prev_end + EPS:
            fails.append(f"gap {fmt_s(prev_end)}-{fmt_s(start)} s: decide that beat (a sound or \"silent\": true)")
        elif i and start < prev_end - EPS:
            fails.append(f"{where} overlaps the one before ({fmt_s(start)} < {fmt_s(prev_end)} s): one event per window")
        if end <= start:
            fails.append(f"{where} ends at {fmt_s(end)} s, not after its start {fmt_s(start)} s")
        if end > duration + EPS:
            fails.append(f"{where} ends at {fmt_s(end)} s, past the {fmt_s(duration)} s picture")
        prev_end = end
        for flag in ("silent", "hero"):
            if flag in s and not isinstance(s[flag], bool):
                raise BadInput(f"{where}: '{flag}' must be true or false")
        if s.get("silent") is True:
            if s.get("hero") is True or s.get("sound") not in (None, ""):
                fails.append(f"{where}: marked silent but also names a sound or a hero beat; pick one")
            continue
        sound = s.get("sound")
        if not isinstance(sound, str) or not sound.strip():
            fails.append(f"{where}: no sound described; name source, material and action, or mark it silent")
            continue
        if len(sound) > 200:
            fails.append(f"{where}: {len(sound)} characters; one event fits in 200")
        bad = sorted({m.group(0).lower() for m in MIX_WORDS.finditer(sound)})
        if bad:
            fails.append(f"{where}: {', '.join(bad)} describe the mix or a mood, not a sound; levels are set in the mix")
        if TWO_EVENTS.search(sound):
            warns.append(f"{where}: reads as two events in a row; split it at the second one")
        if s.get("hero") is True:
            heroes += 1
    if heroes > 2:
        fails.append(f"{heroes} hero beats: pick the one or two the audio must land")
    elif heroes == 0:
        warns.append("no hero beat marked: name the one or two moments the audio must land")
    bounds = set()
    for s in segs:
        if isinstance(s, dict):
            bounds.update((num(s, "start", "segment"), num(s, "end", "segment")))
    slack = 1.0 / fps + EPS
    for c in cuts:
        if not 0 < c < duration:
            raise BadInput(f"cut {fmt_s(c)} s lies outside the picture (0-{fmt_s(duration)} s)")
        if not any(abs(c - b) <= slack for b in bounds):
            fails.append(f"picture cut at {fmt_s(c)} s falls inside a segment; put a boundary on the cut")
    covered = prev_end
    if covered < duration - EPS:
        fails.append(f"map ends at {fmt_s(covered)} s of {fmt_s(duration)} s; decide the tail (a sound or \"silent\": true)")
    return {"ok": not fails, "fails": fails, "warnings": warns, "segments": len(segs), "hero_beats": heroes,
            "covered_s": covered, "duration_s": duration}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="action_map.py", description=__doc__.split("\n")[0])
    ap.add_argument("map")
    ap.add_argument("--cuts", default=None, help="Picture cut times in seconds, comma-separated")
    ap.add_argument("--fps", type=float, default=30.0, help="Picture frame rate; a boundary within one frame of a cut counts")
    try:
        a = ap.parse_args(argv)
    except SystemExit as exc:
        return 2 if exc.code else 0
    try:
        if not math.isfinite(a.fps) or a.fps <= 0:
            raise BadInput("--fps must be a finite number above 0")
        try:
            cuts = [] if a.cuts is None else [float(c) for c in a.cuts.split(",")]
        except ValueError:
            raise BadInput(f"--cuts must be seconds separated by commas, got {a.cuts!r}") from None
        try:
            data = json.loads(Path(a.map).read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise BadInput(f"cannot read {a.map}: {exc}") from None
        verdict = check(data, cuts, a.fps)
    except BadInput as exc:
        print(f"action_map: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(verdict, indent=2, sort_keys=True))
    return 0 if verdict["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
