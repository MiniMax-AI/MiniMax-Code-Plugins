#!/usr/bin/env python3
# Adapted from trailer-tripwire (MIT), github.com/EthanY33/trailer-tripwire at a22c0a4b76c953bb6f2aa0ee16eb2bf5947227b8, src/audit.mjs, src/video-analysis.mjs and src/resolve-bin.mjs. Modified by pawstack: one stdlib Python CLI on system ffmpeg only; the checks and thresholds are rewritten in its own words; the Node package, ffmpeg-static, the reference profile, YouTube/yt-dlp ingest, palette rows, git pre-commit hook and report file are dropped; ffmpeg comes from absolute PATH entries only, never a downloaded binary. Licence notice: NOTICE.md in this skill's folder.
"""trailer_tells.py - flag the measurable tells of a machine-made trailer before the owner watches it.

  python3 scripts/trailer_tells.py CLIP.mp4 [--json] [--scene-threshold 0.15]

Measures scene cuts, black windows, and the audio track with ffmpeg, then reports findings as CRITICAL, WARN
or NOTE: abrupt cuts inside black windows (gradual fades below --scene-threshold are not counted as cuts),
long black holds, a flat (droning) track, dead air, a hot peak, shot length out of human-edit range, width
under 1080 px. It is a pattern tripwire, not a taste verdict: metrics rank fixes, and the owner's eye still
decides (`look-change`).

Exit codes: 0 no CRITICAL or WARN findings (NOTEs allowed); 1 at least one CRITICAL or WARN finding;
2 usage error, no ffmpeg on PATH, or an ffmpeg pass that failed (never read as a clean clip).
Needs Python 3.10+ and ffmpeg on PATH.
"""
from __future__ import annotations

import argparse
from decimal import Decimal
import json
import math
import os
import re
import statistics
import subprocess
import sys

SILENT_DB = -50.0
PROBE_TIMEOUT = 60
PASS_TIMEOUT = 900


class UsageError(Exception):
    pass


class ToolError(Exception):
    pass


def _key(folder: str) -> str:
    return os.path.normcase(os.path.abspath(folder))


def _is_program(path: str) -> bool:
    if not os.path.isfile(path):
        return False
    return os.name == "nt" or os.access(path, os.X_OK)


def resolve_ffmpeg(path_var: str | None = None, cwd: str | None = None, name: str = "ffmpeg") -> str | None:
    """First ffmpeg in an absolute PATH entry that is not the working directory or a relative entry."""
    path_var = os.environ.get("PATH", "") if path_var is None else os.fspath(path_var)
    here = {_key(os.getcwd()), _key(os.path.realpath(os.getcwd()))}
    if cwd is not None:
        here.update({_key(os.fspath(cwd)), _key(os.path.realpath(os.fspath(cwd)))})
    names = [name, name + ".exe"] if os.name == "nt" and not os.path.splitext(name)[1] else [name]
    for entry in path_var.split(os.pathsep):
        entry = entry.strip('"') if os.name == "nt" else entry
        if not os.path.isabs(entry):
            continue
        if _key(entry) in here or _key(os.path.realpath(entry)) in here:
            continue
        for candidate in names:
            full = os.path.join(entry, candidate)
            if _is_program(full):
                return full
    return None


def safe_video(path: str) -> str:
    if not isinstance(path, str) or not path or path.startswith("-"):
        raise UsageError(f"refused {path!r}: options and URLs are not file paths")
    if re.match(r"^[A-Za-z][A-Za-z0-9+.-]*:", path) and not re.match(r"^[A-Za-z]:[\\/]", path):
        raise UsageError(f"refused {path!r}: options and URLs are not file paths")
    return path


def _pct(x: float) -> str:
    return f"{x * 100:.1f}%"


def parse_probe(stderr: str) -> dict:
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", stderr)
    if not m:
        raise ToolError("no duration in the container (an unfinalized recording? remux it first: "
                        "ffmpeg -i in.mp4 -c copy out.mp4)")
    duration = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    if not (math.isfinite(duration) and duration > 0):
        raise ToolError(f"duration of {duration}s is not usable")
    vlines = [l for l in stderr.splitlines()
              if re.search(r"Stream #\d+:\d+.*: Video: ", l) and "attached pic" not in l]
    vline = vlines[0] if vlines else ""
    if not vline:
        raise ToolError("ffmpeg found no video stream")
    sidx = re.search(r"Stream #\d+:(\d+)", vline)
    if not sidx:
        raise ToolError(f"cannot read the stream index from: {vline.strip()[:120]}")
    dims = re.search(r", (\d{2,5})x(\d{2,5})(?:[ ,]|$)", vline)
    if not dims:
        raise ToolError(f"cannot read the frame size from: {vline.strip()[:120]}")
    fps = re.search(r", ([\d.]+) fps\b", vline) or re.search(r", ([\d.]+) tbr\b", vline)
    return {"duration_sec": duration, "width": int(dims.group(1)), "height": int(dims.group(2)),
            "fps": float(fps.group(1)) if fps else None, "video_stream": int(sidx.group(1)),
            "has_audio": bool(re.search(r"Stream #\d+:\d+.*: Audio: ", stderr))}


def parse_shots(stderr: str) -> list[float]:
    return [float(m.group(1)) for m in re.finditer(r"pts_time:([0-9.]+)", stderr)]


def parse_black(stderr: str) -> list[tuple[float, float]]:
    return [(float(m.group(1)), float(m.group(2)))
            for m in re.finditer(r"black_start:([0-9.]+)\s+black_end:([0-9.]+)", stderr)]


def _db(raw: str) -> float:
    return -120.0 if raw.lower() in ("-inf", "nan") else float(raw)


def parse_audio(stderr: str, buckets: int) -> dict:
    rms = [_db(m.group(1)) for m in re.finditer(r"RMS_level=(-?[0-9.]+|-inf|nan)", stderr, re.I)][:buckets]
    peak = -120.0
    for m in re.finditer(r"Peak_level=(-?[0-9.]+|-inf|nan)", stderr, re.I):
        peak = max(peak, _db(m.group(1)))
    return {"rms": rms, "peak_dbfs": peak}


def shot_stats(cuts: list[float], duration: float) -> dict:
    times = sorted([Decimal("0"), *(Decimal(str(c)) for c in cuts), Decimal(str(duration))])
    lengths = [float(times[i] - times[i - 1]) for i in range(1, len(times))]
    if not lengths:
        return {"count": 0, "mean_sec": 0.0, "median_sec": 0.0, "cuts_per_sec": 0.0}
    return {"count": len(lengths), "mean_sec": round(sum(lengths) / len(lengths), 2),
            "median_sec": float(statistics.median(lengths)),
            "cuts_per_sec": round(len(cuts) / duration, 3)}


def fade_fraction(cuts: list[float], windows: list[tuple[float, float]]) -> tuple[int, float]:
    if not cuts:
        return 0, 0.0
    faded = sum(1 for t in cuts if any(start - 0.1 <= t <= end + 0.1 for start, end in windows))
    return faded, faded / len(cuts)


def stdev(values: list[float]) -> float:
    if len(values) < 2:
        return 0.0
    mean = sum(values) / len(values)
    return math.sqrt(sum((v - mean) ** 2 for v in values) / len(values))


def audible_buckets(rms: list[float]) -> list[float]:
    """Buckets at or above -50 dBFS, unless under three exist: then every bucket above digital silence."""
    audible = [v for v in rms if v >= SILENT_DB]
    return audible if len(audible) >= 3 else [v for v in rms if v > -100.0]


def audio_spread(rms: list[float]) -> float | None:
    """RMS spread over the audible buckets, or None when fewer than two are there to vary."""
    usable = audible_buckets(rms)
    return stdev(usable) if len(usable) >= 2 else None


def checklist(m: dict) -> list[tuple[str, str, str]]:
    findings: list[tuple[str, str, str]] = []
    shots = m["shots"]
    if shots["median_sec"] < 0.4 - 1e-12:
        findings.append(("WARN", "pacing",
                         f"median shot {shots['median_sec']:g}s is under 0.4s: reads as music-video churn, not a trailer"))
    elif shots["median_sec"] > 15:
        findings.append(("NOTE", "pacing", f"median shot {shots['median_sec']:g}s: static; only if the long hold is meant"))
    fraction = m["fade_fraction"]
    if shots["count"] >= 3 and fraction > 0.4:
        findings.append(("CRITICAL", "fade-to-black",
                         f"{m['fade_cuts']}/{shots['count'] - 1} cuts sit inside a fade to black ({_pct(fraction)}): "
                         "slideshow rhythm; use hard or match cuts"))
    elif shots["count"] >= 3 and fraction >= 0.2:
        findings.append(("WARN", "fade-to-black", f"{_pct(fraction)} of cuts sit inside a fade to black; use fewer"))
    long_black = [w for w in m["black_windows"] if Decimal(str(w[1])) - Decimal(str(w[0])) > Decimal("1.5")]
    if len(long_black) > 2:
        findings.append(("WARN", "long-black", f"{len(long_black)} black holds longer than 1.5 s: sparse or unfinished"))
    if m["has_audio"]:
        rms = m["rms"]
        silent = (sum(1 for v in rms if v < SILENT_DB) / len(rms)) if rms else 1.0
        if silent > 0.3:
            findings.append(("WARN", "audio-silence",
                             f"{_pct(silent)} of the track is under -50 dBFS: dead air where music should carry"))
        spread = audio_spread(rms)
        if spread is not None and spread < 3:
            findings.append(("CRITICAL", "audio-flat",
                             f"audio RMS stdev is {spread:.2f} dB: a steady drone; composed music swings 8-15 dB"))
        elif spread is not None and spread < 6:
            findings.append(("WARN", "audio-flat",
                             f"audio RMS stdev is {spread:.2f} dB: flatter than a composed track (8-15 dB)"))
        if m["peak_dbfs"] > -1:
            findings.append(("WARN", "audio-peak", f"sample peak {m['peak_dbfs']:g} dBFS is over -1 dBFS: clipping risk"))
    elif m["duration_sec"] > 12:
        findings.append(("NOTE", "no-audio", f"no audio track on {m['duration_sec']:.1f}s: fine only for a silent loop"))
    if m["width"] < 1080:
        findings.append(("WARN", "resolution", f"{m['width']}x{m['height']} is under 1080 px wide: platforms expect 1080p"))
    return findings


def _ffmpeg(ffmpeg: str, args: list[str], timeout: int, runner) -> tuple[int, str]:
    try:
        done = runner([ffmpeg, "-hide_banner", "-nostats", *args], capture_output=True, text=True,
                      encoding="utf-8", errors="replace", timeout=timeout)
    except (OSError, subprocess.SubprocessError) as exc:
        raise ToolError(f"ffmpeg could not run: {exc}") from None
    return done.returncode, done.stderr or ""


def measure(video: str, ffmpeg: str, scene_threshold: float = 0.15, runner=subprocess.run) -> dict:
    code, err = _ffmpeg(ffmpeg, ["-i", video], PROBE_TIMEOUT, runner)
    if code not in (0, 1):
        raise ToolError(f"probe failed (ffmpeg exit {code}): {err[-300:]}")
    if code == 0 and not err.strip():
        raise ToolError("ffmpeg printed nothing for the input")
    m = parse_probe(err)
    duration = m["duration_sec"]

    threshold = f"{scene_threshold:g}"
    stream = f"0:{m['video_stream']}"
    code, err = _ffmpeg(ffmpeg, ["-i", video, "-map", stream, "-vf", f"select='gt(scene,{threshold})',showinfo", "-f", "null", "-"],
                        PASS_TIMEOUT, runner)
    if code != 0:
        raise ToolError(f"shot detection failed (ffmpeg exit {code}): {err[-300:]}")
    cuts = parse_shots(err)
    if any(c > duration + 0.5 or c < 0 for c in cuts):
        raise ToolError(f"shot detection returned a cut outside the clip (0..{duration}s)")

    code, err = _ffmpeg(ffmpeg, ["-i", video, "-map", stream, "-vf", "blackdetect=d=0.2:pic_th=0.98", "-an", "-f", "null", "-"],
                        PASS_TIMEOUT, runner)
    if code != 0:
        raise ToolError(f"fade detection failed (ffmpeg exit {code}): {err[-300:]}")
    windows = parse_black(err)

    rms: list[float] = []
    peak = None
    if m["has_audio"]:
        buckets = max(30, round(duration))
        samples = max(1, round(48000 * duration / buckets))
        whole = round(48000 * duration)
        audio_filter = (
            "[0:a:0]asplit=2[peak_in][rms_in];"
            "[peak_in]astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.Peak_level[peak_out];"
            f"[rms_in]aresample=48000:async=1:first_pts=0,apad=whole_len={whole},atrim=end_sample={whole},"
            f"asetnsamples=n={samples}:p=0,astats=metadata=1:reset=1,"
            "ametadata=print:key=lavfi.astats.Overall.RMS_level[rms_out]"
        )
        code, err = _ffmpeg(ffmpeg, ["-i", video, "-filter_complex", audio_filter,
                                     "-map", "[peak_out]", "-map", "[rms_out]", "-f", "null", "-"],
                            PASS_TIMEOUT, runner)
        if code != 0:
            raise ToolError(f"audio analysis failed (ffmpeg exit {code}): {err[-300:]}")
        audio = parse_audio(err, buckets)
        if not audio["rms"]:
            raise ToolError("audio analysis produced no RMS levels to read")
        rms, peak = audio["rms"], audio["peak_dbfs"]

    faded, fraction = fade_fraction(cuts, windows)
    m.update({"video": video, "scene_threshold": scene_threshold, "shots": shot_stats(cuts, duration),
              "fade_cuts": faded, "fade_fraction": fraction, "black_windows": windows,
              "rms": rms, "peak_dbfs": peak})
    return m


def render(m: dict, findings: list[tuple[str, str, str]]) -> str:
    name = os.path.basename(m["video"])
    lines = [f"# Trailer tells: {name}", "",
             f"- **Duration:** {m['duration_sec']:.1f} s, {m['width']}x{m['height']}"
             + (f" at {m['fps']:g} fps" if m["fps"] else ""),
             f"- **Shots (scene threshold {m['scene_threshold']:g}):** {m['shots']['count']} | "
             f"median {round(m['shots']['median_sec'], 2):g} s | {m['shots']['cuts_per_sec']:g} cuts/s",
             f"- **Fades to black:** {m['fade_cuts']} cuts inside black windows ({_pct(m['fade_fraction'])})"]
    if m["has_audio"]:
        silent = sum(1 for v in m["rms"] if v < SILENT_DB) / len(m["rms"])
        spread = audio_spread(m["rms"])
        shown = f"{spread:.2f} dB" if spread is not None else "N/A"
        lines.append(f"- **Audio:** {_pct(silent)} under -50 dBFS | RMS stdev {shown} "
                     f"| peak {round(m['peak_dbfs'], 1):g} dBFS")
    else:
        lines.append("- **Audio:** none")
    for severity in ("CRITICAL", "WARN", "NOTE"):
        rows = [f"- **[{tag}]** {msg}" for sev, tag, msg in findings if sev == severity]
        if rows:
            lines += ["", f"## {severity}", *rows]
    lines += ["", "_Metrics rank fixes; they never approve a cut. The owner's eye decides (`look-change`)._"]
    return "\n".join(lines)


def main(argv: list[str] | None = None, *, runner=subprocess.run, path_var: str | None = None,
         cwd: str | None = None, stdout=None, stderr=None) -> int:
    stdout = sys.stdout if stdout is None else stdout
    stderr = sys.stderr if stderr is None else stderr
    parser = argparse.ArgumentParser(prog="trailer_tells.py", description="Flag the measurable AI-default tells of a trailer.")
    parser.add_argument("video", help="trailer or cut file (mp4, mov, mkv)")
    parser.add_argument("--json", action="store_true", help="print one JSON object instead of Markdown")
    parser.add_argument("--scene-threshold", type=float, default=0.15, help="ffmpeg scene score for a shot cut (0..1, default 0.15)")
    try:
        args = parser.parse_args(argv)
    except SystemExit as exc:
        return 2 if exc.code else 0
    try:
        video = safe_video(args.video)
        if not (0 < args.scene_threshold < 1):
            raise UsageError(f"--scene-threshold must be between 0 and 1, got {args.scene_threshold:g}")
        ffmpeg = resolve_ffmpeg(path_var, cwd)
        if not ffmpeg:
            raise ToolError("ffmpeg not found on PATH (absolute entries only; install ffmpeg)")
        m = measure(video, ffmpeg, args.scene_threshold, runner)
    except (UsageError, ToolError) as exc:
        print(f"trailer_tells.py: {exc}", file=stderr)
        return 2
    findings = checklist(m)
    code = 1 if any(sev in ("CRITICAL", "WARN") for sev, _, _ in findings) else 0
    if args.json:
        doc = {k: v for k, v in m.items() if k != "rms"}
        doc["black_windows"] = [list(w) for w in m["black_windows"]]
        doc["shots"] = {**m["shots"], "median_sec": round(m["shots"]["median_sec"], 2)}
        doc["fade_fraction"] = round(m["fade_fraction"], 3)
        if m["has_audio"]:
            spread = audio_spread(m["rms"])
            doc["rms_stdev"] = round(spread, 2) if spread is not None else None
            doc["silent_ratio"] = round(sum(1 for v in m["rms"] if v < SILENT_DB) / len(m["rms"]), 3)
        else:
            doc["rms_stdev"] = doc["silent_ratio"] = None
        doc["findings"] = [{"severity": sev, "tag": tag, "message": msg} for sev, tag, msg in findings]
        doc["exit"] = code
        json.dump(doc, stdout, indent=2)
        print(file=stdout)
    else:
        print(render(m, findings), file=stdout)
    return code


if __name__ == "__main__":
    sys.exit(main())
