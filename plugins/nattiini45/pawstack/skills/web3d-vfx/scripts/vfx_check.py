#!/usr/bin/env python3
"""Check a web 3D VFX brief and its budget numbers. Stdlib only.

  vfx_check.py timing BRIEF.json [--kind signature|hit]
  vfx_check.py budget --tier desktop|mobile PEAK.json [--idle REST.json]

BRIEF.json: {"fps": 60, "beats": [{"name": "anticipation", "ms": 180}, ...]}, beats in play order,
named from: anticipation, telegraph, hold, impact, payload, linger.
PEAK.json (VFX only, at the busiest frame; draw calls = renderer.info.render.calls minus the same
frame with VFX switched off): {"draw_calls", "textures", "texture_px", "lights", "fullscreen_layers"}.
REST.json (a frame after every effect ended): {"draw_calls", "lights_on", "post_active"}.
Exit 0 pass, 1 fail, 2 bad input. Prints one JSON verdict.
Adapted from threejs-game-skills (MIT); licence notice: NOTICE.md beside this skill's SKILL.md.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

ORDER = ["anticipation", "telegraph", "hold", "impact", "payload", "linger"]
REQUIRED = {"signature": ORDER, "hit": ["impact", "linger"]}
SHARES = {"anticipation": (0.15, 0.25), "telegraph": (0.10, 0.20), "payload": (0.30, 0.45), "linger": (0.15, 0.25)}
BUDGET = {
    "desktop": {"draw_calls": 45, "textures": 4, "texture_px": 384, "lights": 3, "fullscreen_layers": 3},
    "mobile": {"draw_calls": 20, "textures": 4, "texture_px": 256, "lights": 1, "fullscreen_layers": 2},
}
REST = ["draw_calls", "lights_on", "post_active"]


class BadInput(Exception):
    pass


def json_value(text: str):
    try:
        return json.loads(text, parse_constant=lambda token: (_ for _ in ()).throw(ValueError(f"{token} is not a JSON number")))
    except RecursionError:
        raise ValueError("JSON nesting is too deep for the parser") from None


def load(path: str) -> dict:
    try:
        data = json_value(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise BadInput(f"cannot read {path}: {exc}") from None
    if not isinstance(data, dict):
        raise BadInput(f"{path}: expected a JSON object")
    return data


def number(data: dict, key: str, where: str) -> float:
    v = data.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise BadInput(f"{where}: '{key}' must be a number >= 0")
    try:
        f = float(v)
    except OverflowError:
        raise BadInput(f"{where}: '{key}' is too large to be a finite measurement") from None
    if not math.isfinite(f) or f < 0:
        raise BadInput(f"{where}: '{key}' must be a finite number >= 0")
    return f


def cmd_timing(a) -> dict:
    brief = load(a.brief)
    fps = number(brief, "fps", a.brief)
    beats = brief.get("beats")
    if fps <= 0 or not isinstance(beats, list) or not beats:
        raise BadInput(f"{a.brief}: needs fps > 0 and a non-empty 'beats' list")
    names, ms = [], {}
    for i, b in enumerate(beats):
        if not isinstance(b, dict) or b.get("name") not in ORDER:
            raise BadInput(f"{a.brief}: beat {i} needs a name from {ORDER}")
        if b["name"] in ms:
            raise BadInput(f"{a.brief}: beat '{b['name']}' appears twice")
        names.append(b["name"])
        ms[b["name"]] = number(b, "ms", f"{a.brief} beat {b['name']}")
    fails, warns = [], []
    if names != sorted(names, key=ORDER.index):
        fails.append("beats out of order: " + " -> ".join(names) + "; play order is " + " -> ".join(ORDER))
    missing = [n for n in REQUIRED[a.kind] if n not in ms]
    if missing:
        fails.append(f"{a.kind} effect lacks: " + ", ".join(missing))
    frame = 1000.0 / fps
    for n, v in ms.items():
        if v <= 0:
            fails.append(f"{n} is 0 ms: drop it from the brief or give it time")
    if "impact" in ms and ms["impact"] > 0:
        if frame > 70.0:
            fails.append(f"impact {ms['impact']:g} ms: the peak must snap open within 70 ms, but one frame at {fps:g} fps is {frame:.1f} ms, so the timing and frame-rate constraints cannot both hold")
        elif ms["impact"] < frame:
            fails.append(f"impact {ms['impact']:g} ms is shorter than one frame at {fps:g} fps ({frame:.1f} ms): it may never show")
        elif ms["impact"] > 3 * frame:
            fails.append(f"impact {ms['impact']:g} ms is {ms['impact'] / frame:.1f} frames at {fps:g} fps: the peak must snap open within 3 frames")
        elif ms["impact"] > 70.0:
            fails.append(f"impact {ms['impact']:g} ms: the peak must snap open within 70 ms, not swell")
    if "hold" in ms and ms["hold"] > 0 and not 50 <= ms["hold"] <= 110:
        fails.append(f"hold {ms['hold']:g} ms: the dip before impact reads at 50-110 ms")
    if "linger" in ms and ms["linger"] > 0:
        if ms["linger"] < 400:
            fails.append(f"linger {ms['linger']:g} ms: under 400 ms the effect pops out instead of settling")
        elif ms["linger"] > 1200:
            warns.append(f"linger {ms['linger']:g} ms: over 1200 ms it may clutter the next decision")
    total = sum(ms.values())
    if not math.isfinite(total) or not math.isfinite(total / frame):
        raise BadInput(f"{a.brief}: the beat total and frame count must stay finite")
    if a.kind == "signature" and total > 0:
        for n, (lo, hi) in SHARES.items():
            if n in ms and not lo <= ms[n] / total <= hi:
                warns.append(f"{n} is {ms[n] / total:.0%} of {total:g} ms; typical {lo:.0%}-{hi:.0%}")
    return {"mode": "timing", "kind": a.kind, "ok": not fails, "fails": fails, "warnings": warns,
            "total_ms": total, "frames_at_fps": round(total / frame, 1)}


def cmd_budget(a) -> dict:
    peak = load(a.peak)
    limits = BUDGET[a.tier]
    fails = []
    got = {k: number(peak, k, a.peak) for k in limits}
    for k, cap in limits.items():
        if got[k] > cap:
            fails.append(f"{k} {got[k]:g} > {cap} ({a.tier})")
    rest = None
    if a.idle:
        idle = load(a.idle)
        rest = {k: number(idle, k, a.idle) for k in REST}
        for k in REST:
            if rest[k] > 0:
                fails.append(f"at rest {k} = {rest[k]:g}: a pooled light, mesh or post uniform stayed on after the effect ended")
    return {"mode": "budget", "tier": a.tier, "ok": not fails, "fails": fails, "peak": got, "limits": limits,
            "rest": rest, "rest_checked": bool(a.idle)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="vfx_check.py", description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="mode", required=True)
    t = sub.add_parser("timing")
    t.add_argument("brief")
    t.add_argument("--kind", choices=sorted(REQUIRED), default="signature")
    b = sub.add_parser("budget")
    b.add_argument("peak")
    b.add_argument("--tier", choices=sorted(BUDGET), required=True)
    b.add_argument("--idle")
    try:
        a = ap.parse_args(argv)
    except SystemExit as exc:
        return 2 if exc.code else 0
    try:
        verdict = cmd_timing(a) if a.mode == "timing" else cmd_budget(a)
    except BadInput as exc:
        print(f"vfx_check: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(verdict, indent=2, sort_keys=True))
    return 0 if verdict["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
