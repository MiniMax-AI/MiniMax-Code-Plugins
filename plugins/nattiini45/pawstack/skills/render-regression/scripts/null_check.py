#!/usr/bin/env python3
"""null_check.py - golden-file null tests for offline audio renders (Python 3.10+, standard library only).

  compare GOLDEN RENDER [--tolerance-dbfs -90] [--lag N] [--length-slack N] [--json OUT]
      Null RENDER against GOLDEN: same sample rate and channel count, no NaN/Inf, equal length (within
      --length-slack frames after --lag), and a peak residual at or below the tolerance in dBFS. The --lag
      pre-roll counts as residual against silence, and a silent golden fails (nothing to null against).
      The golden must carry a sidecar (GOLDEN.golden.json, written by `bless`) whose sha256 still matches.
  suite MANIFEST.json [--json OUT]
      Run every case in a manifest: {"tolerance_dbfs": -90, "cases": [{"name": "...", "golden": "...",
      "render": "...", "tolerance_dbfs": -96, "lag": 0, "length_slack": 0}]}. Paths are relative to the manifest.
  bless RENDER GOLDEN --reason "why the reference changes"
      Copy RENDER over GOLDEN and write its sidecar (sha256, format, reason). The only way to change a golden.

Reads RIFF/RF64 WAV: PCM 8/16/24/32-bit and IEEE float 32/64-bit, WAVE_FORMAT_EXTENSIBLE included.
Exit status: 0 all checks passed, 1 a check failed, 2 usage or I/O error.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import shutil
import struct
import sys
from array import array
from pathlib import Path

SILENCE_DBFS = -999.0
SIDECAR_SUFFIX = ".golden.json"


class UsageError(Exception):
    pass


def read_wav(path: Path) -> tuple[int, int, list[list[float]]]:
    """Return (sample_rate, channels, samples per channel as floats in [-1, 1] for PCM)."""
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise UsageError(f"{path}: cannot read ({exc.strerror})") from None
    if len(data) < 12 or data[:4] not in (b"RIFF", b"RF64") or data[8:12] != b"WAVE":
        raise UsageError(f"{path}: not a RIFF/WAVE file")
    pos, fmt, raw = 12, None, None
    while pos + 8 <= len(data):
        cid = data[pos:pos + 4]
        size = struct.unpack("<I", data[pos + 4:pos + 8])[0]
        end = len(data) if size == 0xFFFFFFFF else min(len(data), pos + 8 + size)
        if cid == b"fmt ":
            fmt = data[pos + 8:end]
        elif cid == b"data":
            raw = data[pos + 8:end]
        pos = pos + 8 + size + (size & 1)
    if fmt is None or raw is None or len(fmt) < 16:
        raise UsageError(f"{path}: missing fmt or data chunk")
    tag, channels, rate, _, block_align, bits = struct.unpack("<HHIIHH", fmt[:16])
    if tag == 0xFFFE and len(fmt) >= 26:
        tag = struct.unpack("<H", fmt[24:26])[0]
    if channels < 1 or block_align < 1:
        raise UsageError(f"{path}: invalid channel count or block alignment")
    frames = len(raw) // block_align
    raw = raw[: frames * block_align]
    if tag == 3 and bits in (32, 64):
        flat = array("f" if bits == 32 else "d")
        flat.frombytes(raw)
        if sys.byteorder == "big":
            flat.byteswap()
        values = list(flat)
    elif tag == 1 and bits == 16:
        flat = array("h")
        flat.frombytes(raw)
        if sys.byteorder == "big":
            flat.byteswap()
        values = [v / 32768.0 for v in flat]
    elif tag == 1 and bits == 32:
        flat = array("i")
        flat.frombytes(raw)
        if sys.byteorder == "big":
            flat.byteswap()
        values = [v / 2147483648.0 for v in flat]
    elif tag == 1 and bits == 24:
        values = [int.from_bytes(raw[i:i + 3], "little", signed=True) / 8388608.0 for i in range(0, len(raw), 3)]
    elif tag == 1 and bits == 8:
        values = [(b - 128) / 128.0 for b in raw]
    else:
        raise UsageError(f"{path}: unsupported WAV format (tag {tag}, {bits} bits)")
    return rate, channels, [values[c::channels] for c in range(channels)]


def dbfs(value: float) -> float:
    return 20.0 * math.log10(value) if value > 0 else SILENCE_DBFS


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def sidecar_for(golden: Path) -> Path:
    return golden.with_name(golden.name + SIDECAR_SUFFIX)


def compare(golden: Path, render: Path, tolerance: float, lag: int, slack: int) -> dict:
    """Null one render against its golden; returns a result dict with 'ok' and 'errors'."""
    if not math.isfinite(tolerance):
        raise UsageError(f"tolerance must be a finite dBFS value, got {tolerance}")
    errors: list[str] = []
    side = sidecar_for(golden)
    if not side.is_file():
        errors.append(f"{golden.name}: no {side.name}; create the golden with `bless --reason` so changes are reviewed")
    else:
        try:
            meta = json.loads(side.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise UsageError(f"{side}: unreadable sidecar ({exc})") from None
        if meta.get("sha256") != sha256(golden):
            errors.append(f"{golden.name}: file changed since it was blessed (sha256 differs from {side.name}); re-bless with a reason or restore it")
    g_rate, g_ch, g = read_wav(golden)
    r_rate, r_ch, r = read_wav(render)
    result = {"golden": str(golden), "render": str(render), "tolerance_dbfs": tolerance, "lag": lag,
              "sample_rate": g_rate, "channels": g_ch, "frames_golden": len(g[0]), "frames_render": len(r[0])}
    if g_rate != r_rate:
        errors.append(f"sample rate differs: golden {g_rate} Hz, render {r_rate} Hz")
    if g_ch != r_ch:
        errors.append(f"channel count differs: golden {g_ch}, render {r_ch}")
    bad = sum(1 for ch in r for v in ch if not math.isfinite(v))
    result["nonfinite_samples"] = bad
    if bad:
        errors.append(f"render has {bad} NaN/Inf samples")
    if lag < 0:
        raise UsageError("--lag must be >= 0 (the render's delay against the golden, in frames)")
    usable = len(r[0]) - lag
    if abs(usable - len(g[0])) > slack:
        errors.append(f"length differs: golden {len(g[0])} frames, render {usable} after lag {lag} (slack {slack})")
    peak_res = rms_acc = 0.0
    count = 0
    golden_peak = 0.0
    if g_rate == r_rate and g_ch == r_ch and not bad:
        n = min(len(g[0]), max(0, usable))
        for c in range(g_ch):
            gc, rc = g[c], r[c]
            for i in range(min(lag, len(rc))):
                d = abs(rc[i])
                if d > peak_res:
                    peak_res = d
                rms_acc += d * d
            count += min(lag, len(rc))
            for i in range(n):
                d = abs(rc[i + lag] - gc[i])
                if d > peak_res:
                    peak_res = d
                rms_acc += d * d
                if abs(gc[i]) > golden_peak:
                    golden_peak = abs(gc[i])
            count += n
        if count == 0:
            errors.append("nothing to compare: zero overlapping frames")
        elif golden_peak <= 10 ** (-120 / 20):
            errors.append("golden is silent; a null against silence proves nothing")
    measured = count > 0
    result["residual_peak_dbfs"] = round(dbfs(peak_res), 2) if measured else None
    result["residual_rms_dbfs"] = round(dbfs(math.sqrt(rms_acc / count)), 2) if measured else None
    result["golden_peak_dbfs"] = round(dbfs(golden_peak), 2) if measured else None
    if count and dbfs(peak_res) > tolerance:
        errors.append(f"residual peak {dbfs(peak_res):.2f} dBFS is above the {tolerance:.2f} dBFS tolerance")
    result["errors"] = errors
    result["ok"] = not errors
    return result


def print_result(name: str, res: dict) -> None:
    if res["residual_peak_dbfs"] is None:
        print(f"{name}: residual not measured (tolerance {res['tolerance_dbfs']} dBFS, lag {res['lag']})")
    else:
        print(f"{name}: residual peak {res['residual_peak_dbfs']} dBFS, rms {res['residual_rms_dbfs']} dBFS "
              f"(tolerance {res['tolerance_dbfs']} dBFS, golden peak {res['golden_peak_dbfs']} dBFS, lag {res['lag']})")
    for err in res["errors"]:
        print(f"  FAIL: {err}")


def write_json(path: str | None, payload: dict) -> None:
    if path:
        Path(path).write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def cmd_compare(a) -> int:
    res = compare(Path(a.golden), Path(a.render), a.tolerance_dbfs, a.lag, a.length_slack)
    print_result(Path(a.render).name, res)
    write_json(a.json, {"cases": [res], "ok": res["ok"]})
    print("RESULT: PASS" if res["ok"] else "RESULT: FAIL")
    return 0 if res["ok"] else 1


def cmd_suite(a) -> int:
    manifest = Path(a.manifest)
    try:
        spec = json.loads(manifest.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise UsageError(f"{manifest}: unreadable manifest ({exc})") from None
    if not isinstance(spec, dict):
        raise UsageError(f"{manifest}: the manifest must be a JSON object with a cases list")
    cases = spec.get("cases") or []
    if not isinstance(cases, list) or not all(isinstance(c, dict) for c in cases):
        raise UsageError(f"{manifest}: cases must be a list of objects")
    if not cases:
        raise UsageError(f"{manifest}: no cases")
    base = manifest.parent

    def number(value, kind, label):
        if isinstance(value, bool) or not isinstance(value, (int, float)) or (kind is int and value != int(value)):
            raise UsageError(f"{manifest}: {label} must be {'an integer' if kind is int else 'a number'}, got {value!r}")
        return kind(value)

    default_tol = number(spec.get("tolerance_dbfs", -90.0), float, "tolerance_dbfs")
    results = []
    for case in cases:
        name = case.get("name") or case.get("render")
        if not isinstance(case.get("golden"), str) or not isinstance(case.get("render"), str) \
                or not case["golden"] or not case["render"]:
            raise UsageError(f"{manifest}: case {name!r} needs golden and render paths")
        res = compare(base / case["golden"], base / case["render"],
                      number(case.get("tolerance_dbfs", default_tol), float, f"case {name!r} tolerance_dbfs"),
                      number(case.get("lag", 0), int, f"case {name!r} lag"),
                      number(case.get("length_slack", 0), int, f"case {name!r} length_slack"))
        res["name"] = name
        print_result(name, res)
        results.append(res)
    ok = all(r["ok"] for r in results)
    write_json(a.json, {"cases": results, "ok": ok})
    print(f"{sum(r['ok'] for r in results)}/{len(results)} cases pass")
    print("RESULT: PASS" if ok else "RESULT: FAIL")
    return 0 if ok else 1


def cmd_bless(a) -> int:
    reason = (a.reason or "").strip()
    if len(reason) < 10:
        raise UsageError("--reason must say why the reference changes (at least 10 characters)")
    render, golden = Path(a.render), Path(a.golden)
    rate, channels, samples = read_wav(render)
    bad = sum(1 for ch in samples for v in ch if not math.isfinite(v))
    if bad:
        print(f"FAIL: {render.name} has {bad} NaN/Inf samples; a golden must be clean")
        return 1
    golden.parent.mkdir(parents=True, exist_ok=True)
    if render.resolve() != golden.resolve():
        shutil.copyfile(render, golden)
    meta = {"sha256": sha256(golden), "sample_rate": rate, "channels": channels, "frames": len(samples[0]),
            "reason": reason, "blessed_from": render.name}
    sidecar_for(golden).write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(f"blessed {golden.name} ({len(samples[0])} frames, {rate} Hz, {channels} ch): {reason}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0], formatter_class=argparse.RawDescriptionHelpFormatter,
                                epilog=__doc__.split("\n", 1)[1])
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("compare", help="null one render against its golden")
    c.add_argument("golden")
    c.add_argument("render")
    c.add_argument("--tolerance-dbfs", type=float, default=-90.0)
    c.add_argument("--lag", type=int, default=0, help="render delay against the golden in frames (reported latency)")
    c.add_argument("--length-slack", type=int, default=0, help="allowed length difference in frames")
    c.add_argument("--json", help="write the results here")
    c.set_defaults(func=cmd_compare)
    s = sub.add_parser("suite", help="run every case in a manifest")
    s.add_argument("manifest")
    s.add_argument("--json", help="write the results here")
    s.set_defaults(func=cmd_suite)
    b = sub.add_parser("bless", help="replace a golden with a render, with a reason")
    b.add_argument("render")
    b.add_argument("golden")
    b.add_argument("--reason", required=True)
    b.set_defaults(func=cmd_bless)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except UsageError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
