#!/usr/bin/env python3
# Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853,
# plugins/z-stack/skills/game-cinematic/scripts/cinematic_check.py. Licence notice: NOTICE.md in this skill's folder.
"""Regression signals for lighting and look-development work. Python 3.8+ standard library only.

  stats    <png>                         luminance percentiles, black crush, clipping, dark balance
  compare  --before A.png --after B.png  matched-capture deltas and regression warnings
  squint   <png> --out thumb.png         ~160 px greyscale thumbnail for the value-hierarchy squint test
  curve    [--toe-power ...]             checks a piecewise toe/linear/shoulder tone curve and AgX path to white
  flicker  f0.png f1.png f2.png ...      motion-only flicker: luma reversals per region over a frame sequence
  attribute --base A.png --off L=B.png   ranks which layer's switch-off moves a region (or closes the gap to --ref)
  ref      --ref R.png --render A.png    reference-vs-render luma, floors, saturation and local contrast per grid cell
  sunsky   <png> --lit BOX --shade BOX   sunlit-over-shade luminance ratio in EV
  evidence <file> ... [--list cited.txt] cited captures exist, pass their byte floor and match their format
  scorecard card.json [--claim premium]  ten-category premium/showcase scorecard with automatic failures

Numbers here rank and catch regressions; they never approve a look. Only someone opening the
matched frames (and the owner, for taste) does that.

Exit codes: 0 ok, 1 a check failed (identical before/after, --strict warning, curve invariant,
--expect-identical drift, flicker over --max-pct, a dead layer switch, sun/shade ratio outside its band,
a stub, mislabelled or GIF evidence file, a scorecard claim that does not hold),
2 unusable input (missing file, unsupported PNG, size mismatch).
PNG input: 8-bit or 16-bit, greyscale/RGB/RGBA/palette, non-interlaced; alpha (and any tRNS
transparency) is composited over black, so a transparent pixel counts as black. Convert anything else first,
e.g. `ffmpeg -i in.exr -pix_fmt rgb24 out.png`.
"""
from __future__ import annotations

import argparse
import json
import math
import statistics
import struct
import sys
import zlib
from array import array
from fractions import Fraction
from pathlib import Path

LW = (0.2126, 0.7152, 0.0722)  # Rec.709 luminance weights

# AgX Rec.709 inset/outset matrices as rows (out = M * rgb), values as published with Blender/three.js AgX.
AGX_INSET = (
    (0.842479062253094, 0.0784335999999992, 0.0792237451477643),
    (0.0423282422610123, 0.878468636469772, 0.0791661274605434),
    (0.0423756549057051, 0.0784336, 0.879142973793104),
)
AGX_OUTSET = (
    (1.19687900512017, -0.0980208811401368, -0.0990297440797205),
    (-0.0528968517574562, 1.15190312990417, -0.0989611768448433),
    (-0.0529716355144438, -0.0980434501171241, 1.15107367264116),
)


class InputError(Exception):
    pass


# ---------------------------------------------------------------- PNG I/O (stdlib)

def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def read_png_rgb(path: Path, exact=None, alpha_out=None):
    """Return RGB8 for statistics; optionally keep unrounded RGB16 × alpha16 for exact comparison and alpha on a 0..65535 scale."""
    if not path.is_file():
        raise InputError(f"{path}: file not found")
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise InputError(f"{path}: not a PNG file")
    pos, idat, palette, trns = 8, bytearray(), None, b""
    w = h = depth = ctype = interlace = None
    while pos + 8 <= len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + length]
        pos += 12 + length
        if len(chunk) != length:
            raise InputError(f"{path}: truncated {kind!r} chunk")
        if kind == b"IHDR":
            if length != 13:
                raise InputError(f"{path}: malformed IHDR ({length} bytes, expected 13)")
            w, h, depth, ctype, _c, _f, interlace = struct.unpack(">IIBBBBB", chunk)
        elif kind == b"PLTE":
            palette = chunk
        elif kind == b"tRNS":
            trns = chunk
        elif kind == b"IDAT":
            idat.extend(chunk)
        elif kind == b"IEND":
            break
    if w is None:
        raise InputError(f"{path}: PNG without IHDR")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(ctype)
    if channels is None or interlace != 0 or depth not in (8, 16) or (ctype == 3 and depth != 8):
        raise InputError(f"{path}: unsupported PNG (bit depth {depth}, colour type {ctype}, interlace {interlace}); "
                         "re-save as 8-bit non-interlaced RGB, e.g. ffmpeg -i in.png -pix_fmt rgb24 out.png")
    if w == 0 or h == 0:
        raise InputError(f"{path}: empty image")
    bpp = channels * depth // 8
    key = None
    if ctype in (0, 2) and len(trns) >= 2 * channels:
        key = struct.unpack(">" + "H" * channels, trns[:2 * channels])
    stride = w * bpp
    try:
        raw = zlib.decompress(bytes(idat))
    except zlib.error as exc:
        raise InputError(f"{path}: corrupt image data ({exc})") from None
    if len(raw) < h * (stride + 1):
        raise InputError(f"{path}: truncated image data")
    out = bytearray(w * h * 3)
    prev = bytearray(stride)
    o = 0
    sample = struct.Struct(">" + ("H" if depth == 16 else "B") * channels)
    opaque = (1 << depth) - 1
    scale = 65535 // opaque
    shift = depth - 8
    for y in range(h):
        base = y * (stride + 1)
        f = raw[base]
        row = bytearray(raw[base + 1:base + 1 + stride])
        if f == 1:
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif f == 2:
            for i in range(stride):
                row[i] = (row[i] + prev[i]) & 0xFF
        elif f == 3:
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif f == 4:
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                ul = prev[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + _paeth(left, prev[i], ul)) & 0xFF
        elif f != 0:
            raise InputError(f"{path}: unknown PNG filter {f}")
        for x in range(w):
            px = x * bpp
            if ctype == 3:
                idx = row[px]
                if palette is None or idx * 3 + 2 >= len(palette):
                    raise InputError(f"{path}: palette index out of range")
                r, g, b = palette[idx * 3:idx * 3 + 3]
                alpha = trns[idx] if idx < len(trns) else opaque
            else:
                values = sample.unpack_from(row, px)
                r, g, b = values[:3] if channels >= 3 else (values[0],) * 3
                alpha = values[-1] if channels in (2, 4) else (0 if values == key else opaque)
            if exact is not None:
                factor = alpha * scale * scale
                exact.extend((r * factor, g * factor, b * factor))
            if alpha_out is not None:
                alpha_out.append(alpha * scale)
            a = alpha >> shift
            out[o] = (r >> shift) * a // 255
            out[o + 1] = (g >> shift) * a // 255
            out[o + 2] = (b >> shift) * a // 255
            o += 3
        prev = row
    return w, h, out


def write_png_grey(path: Path, w: int, h: int, grey: bytes) -> None:
    rows = b"".join(b"\x00" + bytes(grey[y * w:(y + 1) * w]) for y in range(h))

    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


# ---------------------------------------------------------------- image statistics

def luma_plane(rgb: bytes, n: int) -> bytearray:
    out = bytearray(n)
    for i in range(n):
        b = i * 3
        y = int(round(LW[0] * rgb[b] + LW[1] * rgb[b + 1] + LW[2] * rgb[b + 2]))
        out[i] = 255 if y > 255 else y
    return out


def percentile(hist, total: int, q: float) -> int:
    target = q * (total - 1)
    acc = 0
    for v, c in enumerate(hist):
        acc += c
        if acc > target:
            return v
    return 255


def analyze(w: int, h: int, rgb: bytes) -> dict:
    n = w * h
    lum = luma_plane(rgb, n)
    hist = [0] * 256
    for v in lum:
        hist[v] += 1
    crush = sum(hist[:3])
    deep = sum(hist[:25])
    white = plateau = 0
    dr = dg = db = dn = 0
    for i in range(n):
        b = i * 3
        r, g, bl = rgb[b], rgb[b + 1], rgb[b + 2]
        mx, mn = max(r, g, bl), min(r, g, bl)
        if mn >= 253:
            white += 1
        elif mx >= 253 and mn < 180:
            plateau += 1  # one or two channels clipped while another is far below: hue-collapse risk
        if 10 <= lum[i] <= 55:
            dr += r
            dg += g
            db += bl
            dn += 1
    hf = {"shadow": [0.0, 0], "midtone": [0.0, 0], "highlight": [0.0, 0]}
    stride = 2 if n > 1_000_000 else 1
    for y in range(1, h - 1, stride):
        row = y * w
        for x in range(1, w - 1, stride):
            i = row + x
            c = lum[i]
            dev = abs(c - (lum[i - 1] + lum[i + 1] + lum[i - w] + lum[i + w]) * 0.25)
            zone = "shadow" if 12 <= c < 90 else "midtone" if 90 <= c < 170 else "highlight" if c >= 180 else None
            if zone:
                hf[zone][0] += dev
                hf[zone][1] += 1
    p = {f"p{int(q * 100):02d}": percentile(hist, n, q) for q in (0.01, 0.05, 0.50, 0.95, 0.99)}
    balance = None
    if dn:
        avg = (dr + dg + db) / (3.0 * dn)
        if avg > 0:
            balance = [round(dr / dn / avg, 3), round(dg / dn / avg, 3), round(db / dn / avg, 3)]
    return {
        "size": [w, h],
        "luma_percentiles_255": p,
        "contrast_p95_over_p05": round(p["p95"] / max(p["p05"], 1), 2),
        "black_crush_pct": round(100.0 * crush / n, 3),
        "deep_shadow_pct": round(100.0 * deep / n, 3),
        "white_clip_pct": round(100.0 * white / n, 3),
        "primary_hue_clip_pct": round(100.0 * plateau / n, 3),
        "dark_rgb_balance": balance,
        "hf_microcontrast_255": {k: round(s / c, 3) if c else 0.0 for k, (s, c) in hf.items()},
    }


def changed_pixels(a, b, threshold: int) -> int:
    n = len(a) // 3
    changed = 0
    for i in range(n):
        k = i * 3
        if abs(a[k] - b[k]) > threshold or abs(a[k + 1] - b[k + 1]) > threshold or abs(a[k + 2] - b[k + 2]) > threshold:
            changed += 1
    return changed


def regression_warnings(before: dict, after: dict) -> list:
    out = []
    ap, bp = after["luma_percentiles_255"], before["luma_percentiles_255"]
    if ap["p01"] > 14:
        out.append(f"elevated black floor in after (p01={ap['p01']}/255): look for an ambient, hemisphere or veiling-glare lift")
    if after["black_crush_pct"] > 18.0:
        out.append(f"near-black crush in after ({after['black_crush_pct']}% <= 2/255): removed fill without real bounce?")
    if after["primary_hue_clip_pct"] > before["primary_hue_clip_pct"] + 0.5:
        out.append(f"single-channel highlight clipping rose ({before['primary_hue_clip_pct']}% -> {after['primary_hue_clip_pct']}%): check path to white")
    if after["hf_microcontrast_255"]["highlight"] > before["hf_microcontrast_255"]["highlight"] + 1.5:
        out.append("high-frequency energy rose in highlights (>180/255): grain not rolling off in skies, or specular aliasing")
    if after["contrast_p95_over_p05"] < 0.8 * before["contrast_p95_over_p05"] and ap["p05"] > bp["p05"]:
        out.append(f"contrast fell ({before['contrast_p95_over_p05']} -> {after['contrast_p95_over_p05']}) with a raised p05: shadows lifted")
    return out


# ---------------------------------------------------------------- commands

def cmd_stats(args) -> int:
    w, h, rgb = read_png_rgb(Path(args.image))
    print(json.dumps(analyze(w, h, rgb), indent=2))
    return 0


def cmd_compare(args) -> int:
    if args.threshold is None:
        args.threshold = 0 if args.expect_identical else 2
    if not 0 <= args.threshold <= 255:
        raise InputError("--threshold must be between 0 and 255")
    if not 0 <= args.tolerance <= 100:
        raise InputError("--tolerance must be a finite percentage between 0 and 100")
    exact = args.expect_identical and args.threshold == 0
    eb, ea = (array("I"), array("I")) if exact else (None, None)
    wb, hb, rb = read_png_rgb(Path(args.before), eb)
    wa, ha, ra = read_png_rgb(Path(args.after), ea)
    if (wb, hb) != (wa, ha):
        raise InputError(f"size mismatch: before {wb}x{hb}, after {wa}x{ha}; capture both at the same resolution")
    before, after = analyze(wb, hb, rb), analyze(wa, ha, ra)
    changed = changed_pixels(eb, ea, 0) if exact else changed_pixels(rb, ra, args.threshold)
    diff = 100.0 * changed / (wb * hb)
    warnings = regression_warnings(before, after)
    failures = []
    if args.expect_identical:
        if changed and diff > args.tolerance:
            failures.append(f"{changed} pixels ({diff:.5f}%) changed, expected <= {args.tolerance}% (kill switch off should restore the baseline)")
    elif changed == 0:
        failures.append("0% of pixels changed: the edit or switch did nothing visible in this capture")
    if args.strict:
        failures.extend(warnings)
    result = {"note": "Regression signals only; open the matched frames to judge the look.",
              "before": str(args.before), "after": str(args.after), "changed_pixels": changed, "changed_pixels_pct": diff,
              "before_stats": before, "after_stats": after, "warnings": warnings, "failures": failures}
    if args.json_out:
        Path(args.json_out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.json_out).write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    bp, ap = before["luma_percentiles_255"], after["luma_percentiles_255"]
    print(f"compare {wb}x{hb}: {diff:.3f}% of pixels changed ({changed} px, threshold {args.threshold}/255)")
    print(f"luma p01/p05/p50/p95     {bp['p01']}/{bp['p05']}/{bp['p50']}/{bp['p95']}  ->  {ap['p01']}/{ap['p05']}/{ap['p50']}/{ap['p95']}")
    for key, label in (("contrast_p95_over_p05", "contrast p95/p05"), ("black_crush_pct", "near-black crush %"),
                       ("deep_shadow_pct", "deep shadow <25 %"), ("white_clip_pct", "white clip %"),
                       ("primary_hue_clip_pct", "1-2 channel clip %")):
        print(f"{label:<24} {before[key]}  ->  {after[key]}")
    print(f"hf shadow/mid/high       {before['hf_microcontrast_255']}  ->  {after['hf_microcontrast_255']}")
    print(f"dark rgb balance         {before['dark_rgb_balance']}  ->  {after['dark_rgb_balance']}")
    for wmsg in warnings:
        print(f"WARN: {wmsg}")
    for fmsg in failures:
        print(f"FAIL: {fmsg}", file=sys.stderr)
    return 1 if failures else 0


def cmd_squint(args) -> int:
    w, h, rgb = read_png_rgb(Path(args.image))
    lum = luma_plane(rgb, w * h)
    tw = max(8, min(args.width, w))
    th = max(1, round(h * tw / w))
    out = bytearray(tw * th)
    for ty in range(th):
        y0, y1 = ty * h // th, max(ty * h // th + 1, (ty + 1) * h // th)
        for tx in range(tw):
            x0, x1 = tx * w // tw, max(tx * w // tw + 1, (tx + 1) * w // tw)
            s = 0
            for y in range(y0, y1):
                r = y * w
                s += sum(lum[r + x0:r + x1])
            out[ty * tw + tx] = s // ((y1 - y0) * (x1 - x0))
    write_png_grey(Path(args.out), tw, th, out)
    n = tw * th
    hist = [0] * 256
    for v in out:
        hist[v] += 1
    p50, top = percentile(hist, n, 0.50), max(out)
    info = {"thumbnail": str(args.out), "size": [tw, th], "p50": p50, "max": top}
    if top - p50 < 8:
        info.update({"anchor_share": 1.0, "anchor_over_median": 1.0, "anchor_centroid": None,
                     "verdict": "flat: no region stands out from the median"})
    else:
        thr = p50 + 0.5 * (top - p50)
        anchor = [(i % tw, i // tw, v) for i, v in enumerate(out) if v > thr]
        cx = sum(x for x, _, _ in anchor) / len(anchor) / tw
        cy = sum(y for _, y, _ in anchor) / len(anchor) / th
        spread = math.sqrt(sum((x / tw - cx) ** 2 + (y / th - cy) ** 2 for x, y, _ in anchor) / len(anchor))
        share = len(anchor) / n
        info.update({"anchor_share": round(share, 3),
                     "anchor_over_median": round(sum(v for _, _, v in anchor) / len(anchor) / max(p50, 1), 2),
                     "anchor_centroid": [round(cx, 3), round(cy, 3)], "anchor_spread": round(spread, 3),
                     "verdict": "competing: bright area is large or scattered" if share > 0.3 or spread > 0.35 else "one anchor reads first"})
    info["note"] = "Open the thumbnail: the intended focal point should read first. Numbers rank; your eye decides."
    print(json.dumps(info, indent=2))
    return 0


def solve_curve(grey, grey_display, contrast, toe_power, white_x):
    slope = grey_display * contrast / grey
    x0 = (grey - grey_display / slope) / (1.0 - 1.0 / toe_power)
    y0 = slope * x0 / toe_power

    def line(x):
        return y0 + slope * (x - x0)

    def residual(x1):
        return (1.0 - line(x1)) * math.exp(-slope * (white_x - x1) / (1.0 - line(x1)))

    lo, hi = grey, min(x0 + (1.0 - y0) / slope, white_x) - 1e-9
    if hi <= lo:
        return {"x0": x0, "y0": y0, "slope": slope, "toe_power": toe_power, "x1": float("nan"), "y1": float("nan"), "rate": float("nan")}
    for _ in range(80):
        mid = 0.5 * (lo + hi)
        if residual(mid) > 1.0 / 1024.0:
            lo = mid
        else:
            hi = mid
    x1 = 0.5 * (lo + hi)
    y1 = line(x1)
    return {"x0": x0, "y0": y0, "slope": slope, "toe_power": toe_power, "x1": x1, "y1": y1, "rate": slope / (1.0 - y1)}


def eval_curve(c, x):
    if x <= 0.0:
        return 0.0
    if x < c["x0"]:
        return c["y0"] * (x / c["x0"]) ** c["toe_power"]
    if x < c["x1"]:
        return c["y0"] + c["slope"] * (x - c["x0"])
    return 1.0 - (1.0 - c["y1"]) * math.exp(-c["rate"] * (x - c["x1"]))


def lin_to_srgb(v):
    v = min(max(v, 0.0), 1.0)
    return 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055


def mat3(m, v):
    return tuple(m[r][0] * v[0] + m[r][1] * v[1] + m[r][2] * v[2] for r in range(3))


def agx(rgb):
    v = mat3(AGX_INSET, tuple(max(c, 0.0) for c in rgb))
    lo, hi = -12.47393, 4.026069
    out = []
    for ch in v:
        t = (min(max(math.log2(max(ch, 1e-10)), lo), hi) - lo) / (hi - lo)
        t2, t4 = t * t, t ** 4
        s = 15.5 * t4 * t2 - 40.14 * t4 * t + 31.96 * t4 - 6.868 * t2 * t + 0.4298 * t2 + 0.1191 * t - 0.00232
        out.append(min(max(s, 0.0), 1.0) ** 2.2)
    return tuple(min(max(c, 0.0), 1.0) for c in mat3(AGX_OUTSET, out))


def cmd_curve(args) -> int:
    grey = 0.18
    if not (args.contrast > 0 and 0 < args.grey_display < 1 and
            0 < args.grey_display * args.contrast / grey < math.inf):
        print("FAIL: --contrast must be positive and --grey-display between 0 and 1 for a finite positive slope", file=sys.stderr)
        return 1
    if not (args.toe_power > 1.0):
        print(f"FAIL: toe power {args.toe_power} must be > 1 (a power toe at or below 1 lifts or flattens blacks)", file=sys.stderr)
        return 1
    c = solve_curve(grey, args.grey_display, args.contrast, args.toe_power, args.white_x)
    fails = []
    if not (0.0 < c["x0"] < grey):
        fails.append(f"toe end x0={c['x0']:.5f} must sit between 0 and middle grey {grey}")
    if not (c["x1"] == c["x1"] and grey < c["x1"] < args.white_x):
        fails.append(f"shoulder start x1={c['x1']} must sit between middle grey and white_x={args.white_x}")
    if not fails:
        eps = 1e-6

        def d(a: float, b: float) -> float:
            return (eval_curve(c, b) - eval_curve(c, a)) / (b - a)

        if abs(d(c["x0"] - eps, c["x0"]) - d(c["x0"], c["x0"] + eps)) > 1e-3:
            fails.append("toe/linear join is not C1 continuous")
        if abs(d(c["x1"] - eps, c["x1"]) - d(c["x1"], c["x1"] + eps)) > 1e-3:
            fails.append("linear/shoulder join is not C1 continuous")
        if abs(eval_curve(c, grey) - args.grey_display) > 1e-6:
            fails.append("middle grey does not land on --grey-display")
        if eval_curve(c, 0.0) != 0.0:
            fails.append("f(0) != 0: black floor is lifted")
        prev = -1.0
        for i in range(-1200, 801):
            x = grey * 2.0 ** (i / 100.0)
            y = eval_curve(c, x)
            if y > 1.0 or y < prev or (x <= args.white_x and y == prev):
                fails.append(f"not monotonic below white (or above 1.0) near {i / 100:+.2f} EV")
                break
            prev = y
        if eval_curve(c, args.white_x) < 0.995:
            fails.append(f"white_x={args.white_x} maps to {eval_curve(c, args.white_x):.4f} < 0.995: no real white point")
    print(f"curve: toe_power={args.toe_power} contrast={args.contrast} grey_display={args.grey_display} white_x={args.white_x}")
    if not fails:
        print("EV vs grey | scene linear | display | sRGB 8-bit | AgX display (grey ramp)")
        for ev in range(-6, 6):
            x = grey * 2.0 ** ev
            y = eval_curve(c, x)
            print(f"{ev:+10d} | {x:12.5f} | {y:7.4f} | {int(round(lin_to_srgb(y) * 255)):10d} | {agx((x, x, x))[0]:.4f}")
        print("AgX path to white for saturated emitters (display RGB 8-bit):")
        for label, s in (("sodium (12, 3, 0.2)", (12.0, 3.0, 0.2)), ("red neon (15, 0.4, 0.2)", (15.0, 0.4, 0.2)),
                         ("cyan sign (0.2, 8, 12)", (0.2, 8.0, 12.0))):
            o = agx(s)
            print(f"  {label:<24} -> {tuple(int(round(lin_to_srgb(v) * 255)) for v in o)}")
    for f in fails:
        print(f"FAIL: {f}", file=sys.stderr)
    if not fails:
        print("curve invariants: OK (f(0)=0, C1 joins, monotonic, grey anchored, reaches white)")
    return 1 if fails else 0


# ---------------------------------------------------------------- layer attribution and motion

TOL_EPS = 1e-9  # a difference equal to a tolerance passes despite float accumulation
EXACT_ONE = 65535 * 65535  # read_png_rgb(exact=...) stores channel x alpha on this scale, for 8-bit and 16-bit input


def srgb_to_linear(v: float) -> float:
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def parse_box(text: str, w: int, h: int, flag: str):
    """Normalised x0,y0,x1,y1 (0..1, top-left origin) -> pixel box [x0, y0, x1, y1) of at least one pixel."""
    try:
        x0, y0, x1, y1 = (Fraction(v.strip()) for v in text.split(","))
    except (ValueError, ZeroDivisionError):
        raise InputError(f"{flag} needs four numbers x0,y0,x1,y1 between 0 and 1, got {text!r}") from None
    if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
        raise InputError(f"{flag} {text!r}: need 0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1")
    bx0, by0 = min(math.floor(x0 * w), w - 1), min(math.floor(y0 * h), h - 1)
    return [bx0, by0, max(bx0 + 1, math.ceil(x1 * w)), max(by0 + 1, math.ceil(y1 * h))]


def parse_grid(text: str):
    try:
        cols, rows = (int(v) for v in text.lower().split("x"))
    except ValueError:
        raise InputError(f"--grid needs COLSxROWS such as 4x3, got {text!r}") from None
    if cols < 1 or rows < 1:
        raise InputError(f"--grid {text!r}: columns and rows must be at least 1")
    return cols, rows


def grid_boxes(w: int, h: int, cols: int, rows: int) -> list:
    if cols > w or rows > h:
        raise InputError(f"--grid {cols}x{rows} needs at least one pixel per cell; this {w}x{h} image allows at most {min(cols, w)}x{min(rows, h)}")
    return [(f"r{r}c{c}", [c * w // cols, r * h // rows, (c + 1) * w // cols, (r + 1) * h // rows])
            for r in range(rows) for c in range(cols)]


def window_starts(lo: int, hi: int, step: int) -> list:
    """Window starts tiling [lo, hi) with one extra edge-aligned window when a remainder is left."""
    starts = list(range(lo, hi - step + 1, step))
    if starts and starts[-1] + step < hi:
        starts.append(hi - step)
    return starts


def box_indices(w: int, box):
    x0, y0, x1, y1 = box
    for y in range(y0, y1):
        yield from range(y * w + x0, y * w + x1)


def load_frames(paths, exact: bool = False):
    size, frames = None, []
    for p in paths:
        buf = array("I") if exact else None
        w, h, rgb = read_png_rgb(Path(p), buf)
        if exact:
            rgb = (rgb, buf)
        if size and (w, h) != size:
            raise InputError(f"size mismatch: {paths[0]} is {size[0]}x{size[1]}, {p} is {w}x{h}; capture every frame at one resolution")
        size = (w, h)
        frames.append(rgb)
    return size[0], size[1], frames


def write_json(path, result: dict) -> None:
    if path:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Path(path).write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


def region_stats(w: int, rgb, lum, box) -> dict:
    """Luma percentiles, mean HSV saturation and median local contrast (luma std in windows up to 8x8) inside one box."""
    hist = [0] * 256
    sats = []
    n = 0
    for i in box_indices(w, box):
        hist[lum[i]] += 1
        k = i * 3
        mx = max(rgb[k], rgb[k + 1], rgb[k + 2])
        if mx:
            sats.append((mx - min(rgb[k], rgb[k + 1], rgb[k + 2])) / mx)
        n += 1
    x0, y0, x1, y1 = box
    sx, sy = min(8, x1 - x0), min(8, y1 - y0)
    stds = []
    for by in window_starts(y0, y1, sy):
        for bx in window_starts(x0, x1, sx):
            vals = [lum[y * w + x] for y in range(by, by + sy) for x in range(bx, bx + sx)]
            m = sum(vals) / len(vals)
            stds.append(math.sqrt(sum((v - m) ** 2 for v in vals) / len(vals)))
    p = {f"p{int(q * 100):02d}": percentile(hist, n, q) for q in (0.01, 0.05, 0.95, 0.99)}
    return {"mean_luma_255": sum(v * c for v, c in enumerate(hist)) / n, **p,
            "range_p95_p05": p["p95"] - p["p05"], "saturation": math.fsum(sats) / n,
            "local_contrast_8x8": statistics.median(stds) if stds else 0.0}


def shown(stats: dict) -> dict:
    """Round region statistics for output only; checks use the unrounded values."""
    return {k: round(v, 3) if isinstance(v, float) else v for k, v in stats.items()}


def mean_abs_rgb(a, b, w: int, box) -> float:
    """Mean |RGB| difference on the 0..255 scale from read_png_rgb's exact buffers (keeps 16-bit precision)."""
    s = n = 0
    for i in box_indices(w, box):
        k = i * 3
        s += abs(a[k] - b[k]) + abs(a[k + 1] - b[k + 1]) + abs(a[k + 2] - b[k + 2])
        n += 3
    return s * 255.0 / (n * EXACT_ONE)


def cmd_flicker(args) -> int:
    if len(args.frames) < 3:
        raise InputError("flicker needs at least 3 frames: a reversal is a step up then down (or down then up)")
    if not 1 <= args.threshold <= 255:
        raise InputError("--threshold must be between 1 and 255")
    if not 0 <= args.max_pct <= 100:
        raise InputError("--max-pct must be a percentage between 0 and 100")
    cols, rows = parse_grid(args.grid)
    t, size, window, steps, counts = args.threshold, None, [], [], None
    for path in args.frames:
        fw, fh, rgb = read_png_rgb(Path(path))
        if size is None:
            size, n = (fw, fh), fw * fh
            counts = array("I", bytes(4 * n))
        elif (fw, fh) != size:
            raise InputError(f"size mismatch: {args.frames[0]} is {size[0]}x{size[1]}, {path} is {fw}x{fh}; capture every frame at one resolution")
        lum = luma_plane(rgb, n)
        del rgb
        if window:
            prev = window[-1]
            steps.append(sum(abs(lum[i] - prev[i]) for i in range(n)) / n)
        window.append(lum)
        if len(window) == 3:
            a, b, c = window
            for i in range(n):
                d1, d2 = b[i] - a[i], c[i] - b[i]
                if (d1 > t and d2 < -t) or (d1 < -t and d2 > t):
                    counts[i] += 1
            window.pop(0)
    w, h = size
    triples = len(args.frames) - 2
    regions = []
    for name, box in grid_boxes(w, h, cols, rows):
        area = (box[2] - box[0]) * (box[3] - box[1])
        hits = sum(counts[i] for i in box_indices(w, box))
        regions.append({"cell": name, "box_px": box, "box_norm": [round(box[0] / w, 4), round(box[1] / h, 4),
                        round(box[2] / w, 4), round(box[3] / h, 4)], "hits": hits, "flicker_pct": 100.0 * hits / (area * triples)})
    worst = max(regions, key=lambda r: r["flicker_pct"])
    overall = 100.0 * sum(counts) / (n * triples)
    med = statistics.median(steps)
    warnings = [f"step {k} -> {k + 1}: mean change {s:.3f}/255 is over 4x the median step ({med:.3f}): exposure pop, cascade or LOD switch?"
                for k, s in enumerate(steps) if s > max(1.0, 4 * med)]
    failures = []
    if worst["flicker_pct"] > args.max_pct:
        failures.append(f"{worst['cell']} {worst['box_px']} reverses {worst['flicker_pct']:.4g}% of pixel-steps ({worst['hits']} reversals, "
                        f"max {args.max_pct}%): shimmer, aliasing, z-fighting or unseeded noise; toggle passes off one at a time on this clip")
    if args.strict:
        failures.extend(warnings)
    if args.heatmap:
        peak = max(max(counts), 1)
        write_png_grey(Path(args.heatmap), w, h, bytes(v * 255 // peak for v in counts))
    result = {"note": "Reversals are luma steps over the threshold that change sign on the next frame. Watch the clip at real fps too.",
              "frames": len(args.frames), "size": [w, h], "threshold_255": t, "overall_flicker_pct": overall,
              "worst_region": worst, "top_regions": sorted(regions, key=lambda r: -r["flicker_pct"])[:5],
              "mean_abs_step_255": [round(v, 3) for v in steps], "warnings": warnings, "failures": failures}
    write_json(args.json_out, result)
    print(f"flicker {len(args.frames)} frames {w}x{h}, threshold {t}/255: {overall:.3f}% reversals overall, "
          f"worst {worst['cell']} {worst['box_px']} {worst['flicker_pct']:.3f}% ({worst['hits']} reversals)")
    print(f"mean |step| per frame /255: {result['mean_abs_step_255']}")
    for m in warnings:
        print(f"WARN: {m}")
    for m in failures:
        print(f"FAIL: {m}", file=sys.stderr)
    return 1 if failures else 0


def cmd_attribute(args) -> int:
    layers = []
    for spec in args.off:
        name, sep, path = spec.partition("=")
        if not sep or not name or not path:
            raise InputError(f"--off needs LAYER=frame.png, got {spec!r}")
        if name in (n for n, _ in layers):
            raise InputError(f"--off {name} given twice")
        layers.append((name, path))
    paths = [args.base] + [p for _, p in layers] + ([args.ref] if args.ref else [])
    w, h, frames = load_frames(paths, exact=True)
    (base, base_x), offs = frames[0], frames[1:1 + len(layers)]
    ref_x = frames[-1][1] if args.ref else None
    box = parse_box(args.region, w, h, "--region") if args.region else [0, 0, w, h]
    n = w * h
    base_lum = luma_plane(base, n)
    base_stats = region_stats(w, base, base_lum, box)
    gap = mean_abs_rgb(base_x, ref_x, w, box) if ref_x is not None else None
    rows, failures = [], []
    for (name, path), (off, off_x) in zip(layers, offs):
        if off_x == base_x:
            failures.append(f"{name}: dead switch, {path} is identical to the base frame; a switch that changes nothing proves nothing")
        off_stats = region_stats(w, off, luma_plane(off, n), box)
        row = {"layer": name, "frame": path, "contribution_255": mean_abs_rgb(base_x, off_x, w, box),
               "luma_added_255": base_stats["mean_luma_255"] - off_stats["mean_luma_255"],
               "black_floor_added_255": base_stats["p01"] - off_stats["p01"],
               "saturation_added": base_stats["saturation"] - off_stats["saturation"]}
        if ref_x is not None:
            gap_off = mean_abs_rgb(off_x, ref_x, w, box)
            row["gap_to_ref_when_off_255"] = gap_off
            row["gap_closed_pct"] = 100.0 * (gap - gap_off) / gap if gap else None
        rows.append(row)
    if ref_x is None:
        rows.sort(key=lambda r: -r["contribution_255"])
    elif gap:
        rows.sort(key=lambda r: -r["gap_closed_pct"])
    else:
        rows.sort(key=lambda r: r["gap_to_ref_when_off_255"])
    notes = []
    if gap is None:
        notes.append("without --ref the order only says what to inspect first, not which layer is wrong")
    elif gap == 0:
        notes.append("nothing to fix in this region; stop here")
    elif all(r["gap_closed_pct"] <= 0 for r in rows):
        by_size = ", ".join(r["layer"] for r in sorted(rows, key=lambda r: -r["contribution_255"]))
        notes.append("no full switch-off improves the match: try intermediate strengths of the layers with the largest "
                     f"contribution first: {by_size}; then switch more layers or look at how layers interact")
    rows = [shown(r) for r in rows]
    result = {"note": "Ranks layers by what switching each one off does to this region; confirm by opening the frames.",
              "base": str(args.base), "ref": str(args.ref) if args.ref else None, "size": [w, h], "region_px": box,
              "gap_to_ref_255": round(gap, 3) if gap is not None else None, "ranking": rows, "notes": notes, "failures": failures}
    write_json(args.json_out, result)
    if gap is None:
        head = ", no --ref: ranked by contribution"
    elif gap:
        head = f", gap to ref {gap:.2f}/255 (mean |RGB|)"
    else:
        head = ", region already matches the reference exactly: ranked by how far each switch-off moves it away"
    head = f"attribute {w}x{h} region {box}" + head
    print(head)
    for k, r in enumerate(rows, 1):
        closed = ""
        if ref_x is not None:
            closed = f"closes {r['gap_closed_pct']:6.1f}% of the gap, " if gap else f"off gap {r['gap_to_ref_when_off_255']:.2f}/255, "
        print(f"{k:2d}. {r['layer']:<14} {closed}contribution {r['contribution_255']:.2f}/255, "
              f"adds luma {r['luma_added_255']:+.1f}, black floor {r['black_floor_added_255']:+d}, saturation {r['saturation_added']:+.3f}")
    for m in notes:
        print(f"NOTE: {m}")
    for m in failures:
        print(f"FAIL: {m}", file=sys.stderr)
    return 1 if failures else 0


def cmd_ref(args) -> int:
    cols, rows = parse_grid(args.grid)
    if not (args.luma_tol > 0 and args.floor_tol > 0 and args.sat_tol > 0 and args.min_local >= 0 and 0 < args.flat_ratio < 1):
        raise InputError("--luma-tol, --floor-tol and --sat-tol must be positive, --min-local not negative and --flat-ratio between 0 and 1")
    wr, hr, rref = read_png_rgb(Path(args.ref))
    wn, hn, rren = read_png_rgb(Path(args.render))
    if (wr, hr) != (wn, hn):
        raise InputError(f"size mismatch: ref {wr}x{hr}, render {wn}x{hn}; resize the reference once to the render size "
                         f"(e.g. ffmpeg -i ref.png -vf scale={wn}:{hn}:flags=area ref-{wn}x{hn}.png) and compare every render against it")
    lref, lren = luma_plane(rref, wr * hr), luma_plane(rren, wn * hn)
    cells = []
    for name, box in grid_boxes(wr, hr, cols, rows):
        a, b = region_stats(wr, rref, lref, box), region_stats(wn, rren, lren, box)
        flags = []
        dl = b["mean_luma_255"] - a["mean_luma_255"]
        if abs(dl) > args.luma_tol + TOL_EPS:
            flags.append(f"{'brighter' if dl > 0 else 'darker'} by {abs(dl):.1f}/255 mean luma")
        if b["p01"] - a["p01"] > args.floor_tol:
            flags.append(f"black floor lifted {a['p01']} -> {b['p01']}: veil from fog, fill, flare or post")
        elif a["p01"] - b["p01"] > args.floor_tol:
            flags.append(f"black floor crushed {a['p01']} -> {b['p01']}")
        if abs(b["p99"] - a["p99"]) > args.floor_tol:
            flags.append(f"highlights {'hotter' if b['p99'] > a['p99'] else 'dulled'} {a['p99']} -> {b['p99']}")
        ds = b["saturation"] - a["saturation"]
        if abs(ds) > args.sat_tol + TOL_EPS:
            flags.append(f"{'oversaturated' if ds > 0 else 'desaturated'} {a['saturation']:.3f} -> {b['saturation']:.3f} saturation")
        la, lb = a["local_contrast_8x8"], b["local_contrast_8x8"]
        if la > args.min_local and lb + TOL_EPS < args.flat_ratio * la:
            flags.append(f"flat: 8x8 local contrast {la:.2f} -> {lb:.2f}")
        elif lb > args.min_local and lb * args.flat_ratio > la + TOL_EPS:
            flags.append(f"busier: 8x8 local contrast {la:.2f} -> {lb:.2f} (noise, grain or over-sharpening)")
        cells.append({"cell": name, "box_px": box, "ref": shown(a), "render": shown(b), "flags": flags})
    flagged = [c for c in cells if c["flags"]]
    result = {"note": "Per-cell gaps rank where to look; read both images side by side before acting.",
              "ref": str(args.ref), "render": str(args.render), "size": [wr, hr], "grid": [cols, rows], "cells": cells,
              "flagged": [c["cell"] for c in flagged]}
    write_json(args.json_out, result)
    print(f"ref vs render {wr}x{hr}, grid {cols}x{rows}: {len(flagged)} of {len(cells)} cells differ beyond tolerance")
    for c in flagged:
        print(f"WARN: {c['cell']}: " + "; ".join(c["flags"]))
    if args.strict and flagged:
        print(f"FAIL: cells off the reference: {', '.join(c['cell'] for c in flagged)}", file=sys.stderr)
        return 1
    return 0


def cmd_sunsky(args) -> int:
    if not args.min_ev < args.max_ev:
        raise InputError("--min-ev must be below --max-ev")
    exact, alpha = array("I"), array("I")
    w, h, _ = read_png_rgb(Path(args.image), exact, alpha)

    def mean_linear(box):
        s = [0.0, 0.0, 0.0]
        n = 0
        for i in box_indices(w, box):
            k = i * 3
            for c in range(3):
                s[c] += srgb_to_linear(exact[k + c] / EXACT_ONE)
            n += 1
        return [v / n for v in s]

    lit_box, shade_box = parse_box(args.lit, w, h, "--lit"), parse_box(args.shade, w, h, "--shade")
    for flag, box in (("--lit", lit_box), ("--shade", shade_box)):
        if any(alpha[i] != 65535 for i in box_indices(w, box)):
            raise InputError(f"{flag} box {box} holds translucent pixels; sRGB values cannot be decoded after compositing, "
                             "so capture the patch opaque (alpha off or flattened in the renderer)")
    lit, shade = mean_linear(lit_box), mean_linear(shade_box)
    y_lit, y_shade = (sum(LW[c] * v[c] for c in range(3)) for v in (lit, shade))
    ev = math.log2(y_lit / y_shade) if y_lit > 0 and y_shade > 0 else None
    failures = []
    if y_lit <= 0:
        failures.append("lit region is black: wrong box, or the sun does not reach it")
    elif ev is None:
        failures.append("shade crushed to pure black: the shade gets no sky or bounce light")
    elif ev < args.min_ev:
        failures.append(f"flat: sunlit reads only {ev:.2f} EV over shade (min {args.min_ev}); the shade fill is too strong "
                        "or the sky light skips occlusion")
    elif ev > args.max_ev:
        failures.append(f"shade crushed: sunlit reads {ev:.2f} EV over shade (max {args.max_ev}); the shade lacks sky or bounce light")

    def blue_red(v):
        return v[2] / v[0] if v[0] > 0 else None

    cooler = None
    if blue_red(lit) is not None and blue_red(shade) is not None:
        cooler = blue_red(shade) > blue_red(lit)
    result = {"note": "Decodes the PNG as sRGB. For the scene ratio, capture one clay material with tone mapping off, still sRGB-encoded.",
              "image": str(args.image), "lit_box_px": lit_box, "shade_box_px": shade_box,
              "lit_linear_rgb": [round(v, 5) for v in lit], "shade_linear_rgb": [round(v, 5) for v in shade],
              "lit_over_shade": round(y_lit / y_shade, 3) if ev is not None else None,
              "lit_over_shade_ev": round(ev, 3) if ev is not None else None,
              "shade_cooler_than_lit": cooler, "failures": failures}
    write_json(args.json_out, result)
    shown = f"{ev:.2f} EV ({y_lit / y_shade:.2f}:1)" if ev is not None else "undefined"
    print(f"sunsky {w}x{h}: lit {lit_box} over shade {shade_box} = {shown}, band {args.min_ev}..{args.max_ev} EV; "
          f"shade cooler than lit: {cooler}")
    for m in failures:
        print(f"FAIL: {m}", file=sys.stderr)
    return 1 if failures else 0


# ---------------------------------------------------------------- evidence files and the premium scorecard
# Byte floors and the scorecard thresholds are adapted from threejs-game-skills (MIT); NOTICE.md in this skill's folder.

STILL_BRANDS = {b"avif", b"avis", b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"hevm", b"hevs",
                b"mif1", b"msf1", b"miaf", b"jxl ", b"jp2 "}
AUDIO_BRANDS = {b"M4A ", b"M4B ", b"M4P ", b"F4A ", b"F4B "}
FTYP_CAP = 65536


def read_ftyp(fh, head: bytes, size: int) -> bytes | None:
    """The leading `ftyp` box when its declared size is complete within the file, else None."""
    if len(head) < 16 or head[4:8] != b"ftyp":
        return None
    box = int.from_bytes(head[0:4], "big")
    if box == 1:
        box = int.from_bytes(head[8:16], "big")
    elif box == 0:
        box = size
    if box < 16 or size - box < 8 or box > FTYP_CAP:
        return None
    data = head if box <= len(head) else head + fh.read(box - len(head))
    return data[:box] if len(data) >= box else None


def ftyp_brands(box: bytes | None) -> list[bytes]:
    """The major brand and compatible brands listed inside one declared `ftyp` box."""
    if not box:
        return []
    start = 16 if int.from_bytes(box[0:4], "big") == 1 else 8
    body = box[start:]
    if len(body) < 8 or len(body) % 4 != 0:
        return []
    brands = [body[0:4]] + [body[i:i + 4] for i in range(8, len(body), 4)]
    return [b for b in brands if len(b) == 4]


def json_value(text: str):
    """json.loads refusing NaN/Infinity and reporting nesting past the parser limit as bad JSON."""
    try:
        return json.loads(text, parse_constant=lambda token: (_ for _ in ()).throw(ValueError(f"{token} is not a JSON number")))
    except RecursionError:
        raise ValueError("JSON nesting is too deep for the parser") from None


EVIDENCE = {  # extension -> (byte floor, magic test)
    ".png": (1024, lambda b: b.startswith(b"\x89PNG\r\n\x1a\n")),
    ".jpg": (1024, lambda b: b.startswith(b"\xff\xd8\xff")),
    ".jpeg": (1024, lambda b: b.startswith(b"\xff\xd8\xff")),
    ".webp": (512, lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP"),
    ".mp4": (1024, None),
    ".mov": (1024, None),
    ".webm": (1024, lambda b: b.startswith(b"\x1a\x45\xdf\xa3")),
    ".mkv": (1024, lambda b: b.startswith(b"\x1a\x45\xdf\xa3")),
    ".wav": (512, lambda b: b[:4] == b"RIFF" and b[8:12] == b"WAVE"),
    ".flac": (512, lambda b: b.startswith(b"fLaC")),
    ".glb": (1024, lambda b: b.startswith(b"glTF")),
    ".json": (2, None),
}
CATEGORIES = ("art_direction", "hero", "obstacles", "interactables", "world", "materials", "lighting",
              "vfx_motion", "ui_hud", "performance")


def check_evidence_file(p: Path) -> str:
    ext = p.suffix.lower()
    if ext == ".gif":
        return "GIF is never review evidence (banding, dropped frames): capture PNG or real-fps MP4"
    if ext not in EVIDENCE:
        return f"{ext or 'no extension'} is not an evidence format here ({', '.join(sorted(EVIDENCE))})"
    try:
        if p.is_symlink() or not p.is_file():
            return "missing or not a regular file"
        floor, magic = EVIDENCE[ext]
        size = p.stat().st_size
        if size < floor:
            return f"{size} bytes, under the {floor}-byte floor: a stub or truncated write, not evidence"
        with p.open("rb") as fh:
            head = fh.read(64)
            brands = ftyp_brands(read_ftyp(fh, head, size)) if ext in (".mp4", ".mov") else []
    except OSError as exc:
        return f"cannot read: {exc.strerror or exc}"
    if ext in (".mp4", ".mov"):
        if brands and brands[0] in AUDIO_BRANDS:
            return f"an audio-only recording renamed {ext} (ftyp major brand {brands[0].decode('latin-1')}): it is not motion evidence"
        matched = bool(brands) and not any(b in STILL_BRANDS for b in brands)
        if ext == ".mov" and not brands:
            matched = head[4:8] in (b"moov", b"wide", b"mdat")
        if not matched:
            still = [b for b in brands if b in STILL_BRANDS]
            if still:
                return f"a still image renamed {ext} (ftyp brand {still[0].decode('latin-1')}): a still is not motion evidence"
            return f"content is not {ext[1:].upper()} (header does not match the extension)"
    if magic is not None and not magic(head):
        return f"content is not {ext[1:].upper()} (header does not match the extension)"
    if ext == ".json":
        try:
            if json_value(p.read_text(encoding="utf-8")) in ({}, [], None, ""):
                return "empty JSON"
        except OSError as exc:
            return f"cannot read: {exc.strerror or exc}"
        except (UnicodeDecodeError, ValueError) as exc:
            return f"not valid JSON: {exc}"
    return ""


def cmd_evidence(args) -> int:
    paths = [Path(p) for p in args.files]
    if args.list:
        lst = Path(args.list)
        try:
            lines = lst.read_text(encoding="utf-8").splitlines()
        except (OSError, UnicodeDecodeError) as exc:
            raise InputError(f"cannot read --list {lst}: {exc}") from None
        paths += [(lst.parent / ln.strip()) for ln in lines if ln.strip() and not ln.lstrip().startswith("#")]
    if not paths:
        raise InputError("name the cited files or give --list; an empty evidence set proves nothing")
    rows = [{"path": str(p), "problem": check_evidence_file(p)} for p in paths]
    bad = [r for r in rows if r["problem"]]
    result = {"files": len(rows), "failed": len(bad), "rows": rows}
    write_json(args.json_out, result)
    for r in rows:
        print(f"{'FAIL' if r['problem'] else 'ok  '} {r['path']}" + (f": {r['problem']}" if r["problem"] else ""))
    print(f"{len(rows) - len(bad)}/{len(rows)} cited files are real evidence")
    return 1 if bad else 0


def cmd_scorecard(args) -> int:
    try:
        card = json_value(Path(args.card).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise InputError(f"cannot read scorecard {args.card}: {exc}") from None
    cats = card.get("categories") if isinstance(card, dict) else None
    if not isinstance(cats, dict) or set(cats) != set(CATEGORIES):
        raise InputError(f"'categories' must hold exactly: {', '.join(CATEGORIES)}")
    scores = {}
    for name in CATEGORIES:
        c = cats[name]
        if not isinstance(c, dict):
            raise InputError(f"{name}: expected an object with score, genre and evidence")
        s = c.get("score")
        if isinstance(s, bool) or not isinstance(s, (int, float)) or not 0 <= s <= 3:
            raise InputError(f"{name}: score must be a number from 0 to 3")
        for key in ("genre", "evidence"):
            if not isinstance(c.get(key), str) or not c[key].strip():
                raise InputError(f"{name}: '{key}' must name what the category means in this game and the capture behind the score")
        scores[name] = float(s)
    auto = card.get("automatic_failures", [])
    if not isinstance(auto, list) or not all(isinstance(a, str) for a in auto):
        raise InputError("'automatic_failures' must be a list of the failures still standing")
    def evidence_text(key: str) -> str:
        value = card.get(key)
        return value.strip() if isinstance(value, str) else ""

    diag = bool(evidence_text("renderer_diagnostics"))
    perf = bool(evidence_text("perf_before_after"))
    avg = math.fsum(scores.values()) / len(scores)
    low = sorted(n for n, s in scores.items() if s < 2)
    threes = sum(1 for s in scores.values() if s >= 3)
    blockers = {"premium": [], "showcase": []}
    for level in blockers:
        b = blockers[level]
        if low:
            b.append("below 2: " + ", ".join(low))
        if auto:
            b.append(f"{len(auto)} automatic failure(s) standing")
        if not diag:
            b.append("no renderer diagnostics after the graphics work")
    if avg < 2.3:
        blockers["premium"].append(f"average {avg:.2f} < 2.3")
    if avg < 2.7:
        blockers["showcase"].append(f"average {avg:.2f} < 2.7")
    if threes < 6:
        blockers["showcase"].append(f"{threes} categories at 3, showcase needs 6")
    if not perf:
        blockers["showcase"].append("no before/after performance evidence")
    level = "showcase" if not blockers["showcase"] else "premium" if not blockers["premium"] else "below premium"
    result = {"average": round(avg, 3), "level": level, "categories_below_2": low, "at_3": threes,
              "automatic_failures": auto, "blockers": blockers,
              "note": "the score ranks passes; the owner's eye decides the look (look-change)"}
    write_json(args.json_out, result)
    print(json.dumps(result, indent=2))
    if args.claim and blockers[args.claim]:
        print(f"claim '{args.claim}' not met: " + "; ".join(blockers[args.claim]), file=sys.stderr)
        return 1
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Look-development regression signals (stdlib only).")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("stats", help="Luminance and clipping statistics for one PNG")
    s.add_argument("image")
    c = sub.add_parser("compare", help="Compare matched before/after PNG captures")
    c.add_argument("--before", required=True)
    c.add_argument("--after", required=True)
    c.add_argument("--threshold", type=int, default=None, help="Per-channel change threshold 0..255 (default 2; 0 with --expect-identical, so the kill-switch check is exact)")
    c.add_argument("--json-out", help="Write the full diagnostics as JSON")
    c.add_argument("--strict", action="store_true", help="Exit 1 on any regression warning")
    c.add_argument("--expect-identical", action="store_true", help="Kill-switch check: exit 1 if more than --tolerance %% changed")
    c.add_argument("--tolerance", type=float, default=0.0, help="Allowed changed-pixel %% with --expect-identical (0..100)")
    q = sub.add_parser("squint", help="Greyscale thumbnail and value-hierarchy numbers")
    q.add_argument("image")
    q.add_argument("--out", required=True, help="Thumbnail PNG path")
    q.add_argument("--width", type=int, default=160)
    k = sub.add_parser("curve", help="Check a toe/linear/shoulder tone curve and the AgX path to white")
    k.add_argument("--toe-power", type=float, default=1.6)
    k.add_argument("--grey-display", type=float, default=0.20, help="Display-linear value for scene grey 0.18")
    k.add_argument("--contrast", type=float, default=1.35, help="Mid-tone slope multiplier")
    k.add_argument("--white-x", type=float, default=2.16, help="Scene-linear value that must reach display white")
    f = sub.add_parser("flicker", help="Motion-only flicker: luma reversals over a frame sequence, worst grid region")
    f.add_argument("frames", nargs="+", help="Three or more frames in order, same size (static camera or a monotonic sub-pixel push)")
    f.add_argument("--threshold", type=int, default=10, help="Luma step 1..255 that counts as a move (default 10)")
    f.add_argument("--max-pct", type=float, default=1.0, help="Exit 1 when any grid region reverses more than this %% of pixel-steps")
    f.add_argument("--grid", default="8x6", help="Regions for the worst-region report, COLSxROWS (default 8x6)")
    f.add_argument("--heatmap", help="Write a greyscale PNG of reversals per pixel, the busiest pixel white")
    f.add_argument("--json-out", help="Write the full diagnostics as JSON")
    f.add_argument("--strict", action="store_true", help="Also exit 1 on frame-step pops (a step over 1/255 and over 4x the median step)")
    t = sub.add_parser("attribute", help="Rank which layer's switch-off moves a region most, or closes the gap to a reference")
    t.add_argument("--base", required=True, help="Final frame with every layer on")
    t.add_argument("--off", action="append", required=True, metavar="LAYER=PNG", help="Same shot with one layer switched off; repeat per layer")
    t.add_argument("--ref", help="Reference frame: rank layers by how much of the gap switching them off closes")
    t.add_argument("--region", help="Normalised x0,y0,x1,y1 box to judge (default whole frame)")
    t.add_argument("--json-out", help="Write the full diagnostics as JSON")
    g = sub.add_parser("ref", help="Reference-vs-render metrics per grid cell: luma, black/white floor, saturation, local contrast")
    g.add_argument("--ref", required=True, help="Reference PNG at the render's exact size")
    g.add_argument("--render", required=True)
    g.add_argument("--grid", default="4x3", help="COLSxROWS (default 4x3)")
    g.add_argument("--luma-tol", type=float, default=12.0, help="Mean luma difference /255 that flags a cell (default 12)")
    g.add_argument("--floor-tol", type=float, default=10.0, help="p01/p99 shift /255 that flags a cell (default 10)")
    g.add_argument("--sat-tol", type=float, default=0.10, help="Mean saturation difference that flags a cell (default 0.10)")
    g.add_argument("--flat-ratio", type=float, default=0.6, help="Local-contrast ratio below which a cell reads flat (default 0.6)")
    g.add_argument("--min-local", type=float, default=4.0, help="Local contrast /255 a cell needs before it can read flat or busier (default 4)")
    g.add_argument("--json-out", help="Write the full diagnostics as JSON")
    g.add_argument("--strict", action="store_true", help="Exit 1 when any cell is flagged")
    y = sub.add_parser("sunsky", help="Sunlit-over-shade luminance ratio in EV from two boxes on one material")
    y.add_argument("image", help="sRGB-encoded PNG (convert linear exports first)")
    y.add_argument("--lit", required=True, help="Normalised x0,y0,x1,y1 box in direct sun")
    y.add_argument("--shade", required=True, help="Normalised box on the same material in shade")
    y.add_argument("--min-ev", type=float, default=1.0, help="Below this the frame reads overcast or over-filled (default 1)")
    y.add_argument("--max-ev", type=float, default=5.0, help="Above this the shade crushes (default 5)")
    y.add_argument("--json-out", help="Write the full diagnostics as JSON")
    e = sub.add_parser("evidence", help="Cited captures exist, pass their byte floor, match their format; GIF refused")
    e.add_argument("files", nargs="*")
    e.add_argument("--list", help="Text file of cited paths, one per line, relative to the file; # starts a comment")
    e.add_argument("--json-out", help="Write the per-file rows as JSON")
    r = sub.add_parser("scorecard", help="Ten-category premium/showcase scorecard (0-3 each) with automatic failures")
    r.add_argument("card", help="JSON: categories{key: {score, genre, evidence}}, automatic_failures, renderer_diagnostics, perf_before_after")
    r.add_argument("--claim", choices=("premium", "showcase"), help="Exit 1 when this level does not hold")
    r.add_argument("--json-out", help="Write the verdict as JSON")
    args = ap.parse_args(argv)
    try:
        return {"stats": cmd_stats, "compare": cmd_compare, "squint": cmd_squint, "curve": cmd_curve, "flicker": cmd_flicker,
                "attribute": cmd_attribute, "ref": cmd_ref, "sunsky": cmd_sunsky, "evidence": cmd_evidence,
                "scorecard": cmd_scorecard}[args.cmd](args)
    except InputError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
