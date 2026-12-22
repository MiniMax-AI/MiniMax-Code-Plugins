#!/usr/bin/env python3
# Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853,
# plugins/z-stack/skills/tpose-turnaround/scripts/align_turnaround.py. Licence notice: NOTICE.md in this skill's folder.
"""Align four orthographic turnaround views (front, back, left, right) onto identical square PNGs
with the same crown row and foot baseline, write a guide-line check strip, and check alignment.

  align  --front F --back B --left L --right R --out-dir DIR [--prefix P] [--size 1024] ...
  check  --front F --back B --left L --right R [--tolerance 2]

Background: border-connected near-white pixels (within --bg-threshold of 255 on every channel) are
flood-filled to pure white; interior whites (eyes, feathers, clothing) are kept.
Every view is scaled uniformly (never stretched) so the subject spans the same rows, centred
horizontally; the widest view sets the scale so nothing is cropped.

Exit codes: 0 ok; 1 check failed (rows drift beyond --tolerance, subject touches the canvas edge,
views differ in size); 2 unusable input (missing file, blank image, unsupported PNG).
Python 3.8+ standard library only. Input: 8-bit RGB/RGBA/grey PNG, non-interlaced; convert other
formats first, e.g. `ffmpeg -i view.jpg view.png`. Pure Python: expect a few seconds per 1024 px view.
"""
from __future__ import annotations

import argparse
import json
import struct
import sys
import zlib
from collections import deque
from pathlib import Path

VIEWS = ("left", "right", "front", "back")
GUIDE_FRACS = (0.0, 0.10, 0.30, 0.65, 1.0)


class InputError(Exception):
    pass


class Image:
    """8-bit RGB or RGBA pixels in one bytearray."""

    def __init__(self, w: int, h: int, ch: int, px: bytearray):
        self.w, self.h, self.ch, self.px = w, h, ch, px


def _paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def read_png(path: Path) -> Image:
    if not path.is_file():
        raise InputError(f"{path}: file not found")
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise InputError(f"{path}: not a PNG (convert first, e.g. ffmpeg -i in.jpg out.png)")
    pos, idat, hdr = 8, bytearray(), None
    while pos + 8 <= len(data):
        n = struct.unpack(">I", data[pos:pos + 4])[0]
        kind, body = data[pos + 4:pos + 8], data[pos + 8:pos + 8 + n]
        pos += 12 + n
        if kind == b"IHDR":
            hdr = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            idat.extend(body)
        elif kind == b"IEND":
            break
    if hdr is None:
        raise InputError(f"{path}: PNG without IHDR")
    w, h, depth, ctype, _c, _f, inter = hdr
    src_ch = {0: 1, 2: 3, 4: 2, 6: 4}.get(ctype)
    if src_ch is None or depth != 8 or inter != 0:
        raise InputError(f"{path}: unsupported PNG (depth {depth}, colour type {ctype}, interlace {inter}); "
                         "re-save as 8-bit RGB(A), e.g. ffmpeg -i in.png -pix_fmt rgba out.png")
    stride = w * src_ch
    raw = zlib.decompress(bytes(idat))
    if len(raw) < h * (stride + 1):
        raise InputError(f"{path}: truncated image data")
    out_ch = 4 if src_ch in (2, 4) else 3
    out = bytearray(w * h * out_ch)
    prev = bytearray(stride)
    bpp = src_ch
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
                row[i] = (row[i] + (((row[i - bpp] if i >= bpp else 0) + prev[i]) >> 1)) & 0xFF
        elif f == 4:
            for i in range(stride):
                row[i] = (row[i] + _paeth(row[i - bpp] if i >= bpp else 0, prev[i], prev[i - bpp] if i >= bpp else 0)) & 0xFF
        elif f != 0:
            raise InputError(f"{path}: unknown PNG filter {f}")
        o = y * w * out_ch
        if src_ch == 3 or src_ch == 4:
            out[o:o + w * out_ch] = row
        else:
            for x in range(w):
                g = row[x * src_ch]
                k = o + x * out_ch
                out[k] = out[k + 1] = out[k + 2] = g
                if out_ch == 4:
                    out[k + 3] = row[x * src_ch + 1]
        prev = row
    img = Image(w, h, out_ch, out)
    if out_ch == 4:  # composite transparency onto white so background detection sees white
        rgb = bytearray(w * h * 3)
        for i in range(w * h):
            a = out[i * 4 + 3]
            for c in range(3):
                rgb[i * 3 + c] = (out[i * 4 + c] * a + 255 * (255 - a) + 127) // 255
        img = Image(w, h, 3, rgb)
    return img


def write_png(path: Path, img: Image) -> None:
    color = 6 if img.ch == 4 else 2
    stride = img.w * img.ch
    rows = b"".join(b"\x00" + bytes(img.px[y * stride:(y + 1) * stride]) for y in range(img.h))

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", img.w, img.h, 8, color, 0, 0, 0))
                     + chunk(b"IDAT", zlib.compress(rows, 6)) + chunk(b"IEND", b""))


def exterior_mask(img: Image, threshold: int) -> bytearray:
    """1 where a pixel is near-white and connected to the border, else 0."""
    w, h, px = img.w, img.h, img.px
    lim = 255 - threshold
    mask = bytearray(w * h)

    def bg(i):
        k = i * 3
        return px[k] >= lim and px[k + 1] >= lim and px[k + 2] >= lim

    q = deque()
    for i in list(range(w)) + list(range((h - 1) * w, h * w)) + [y * w for y in range(h)] + [y * w + w - 1 for y in range(h)]:
        if not mask[i] and bg(i):
            mask[i] = 1
            q.append(i)
    while q:
        i = q.popleft()
        x = i % w
        for j in ((i - 1) if x > 0 else -1, (i + 1) if x + 1 < w else -1, i - w, i + w):
            if 0 <= j < w * h and not mask[j] and bg(j):
                mask[j] = 1
                q.append(j)
    return mask


def bbox(mask: bytearray, w: int, h: int):
    x0, y0, x1, y1 = w, h, -1, -1
    for y in range(h):
        row = mask[y * w:(y + 1) * w]
        if row.count(1) == w:
            continue
        y0 = min(y0, y)
        y1 = y
        first = row.find(0)
        last = row.rfind(0)
        x0 = min(x0, first)
        x1 = max(x1, last)
    if y1 < 0:
        return None
    return x0, y0, x1 + 1, y1 + 1


def _weights(n_in: int, n_out: int):
    scale = n_in / n_out
    support = max(1.0, scale)
    table = []
    for i in range(n_out):
        center = (i + 0.5) * scale
        lo = max(0, int(center - support))
        hi = min(n_in, int(center + support) + 1)
        ws = [(j, max(0.0, 1.0 - abs((j + 0.5 - center) / support))) for j in range(lo, hi)]
        ws = [(j, v) for j, v in ws if v > 0] or [(min(n_in - 1, int(center)), 1.0)]
        tot = sum(v for _, v in ws)
        table.append([(j, v / tot) for j, v in ws])
    return table


def resize(img: Image, nw: int, nh: int) -> Image:
    """Separable triangle filter, widened when shrinking (area-correct antialiasing)."""
    ch = img.ch
    wx, wy = _weights(img.w, nw), _weights(img.h, nh)
    tmp = [None] * img.h
    for y in range(img.h):
        src = img.px[y * img.w * ch:(y + 1) * img.w * ch]
        row = [0.0] * (nw * ch)
        for x, taps in enumerate(wx):
            for c in range(ch):
                row[x * ch + c] = sum(src[j * ch + c] * v for j, v in taps)
        tmp[y] = row
    out = bytearray(nw * nh * ch)
    for y, taps in enumerate(wy):
        o = y * nw * ch
        for k in range(nw * ch):
            val = int(sum(tmp[j][k] * v for j, v in taps) + 0.5)
            out[o + k] = 255 if val > 255 else (0 if val < 0 else val)
    return Image(nw, nh, ch, out)


def crop(img: Image, box) -> Image:
    x0, y0, x1, y1 = box
    ch = img.ch
    out = bytearray()
    for y in range(y0, y1):
        out += img.px[(y * img.w + x0) * ch:(y * img.w + x1) * ch]
    return Image(x1 - x0, y1 - y0, ch, out)


def load_view(path: Path, threshold: int):
    img = read_png(path)
    mask = exterior_mask(img, threshold)
    for i, m in enumerate(mask):
        if m:
            img.px[i * 3:i * 3 + 3] = b"\xff\xff\xff"
    box = bbox(mask, img.w, img.h)
    if box is None:
        raise InputError(f"{path}: no subject found (blank or all-white image)")
    return img, mask, box


def cmd_align(args) -> int:
    paths = {v: Path(getattr(args, v)) for v in VIEWS}
    loaded = {v: load_view(p, args.bg_threshold) for v, p in paths.items()}
    size = args.size
    max_aspect = max((b[2] - b[0]) / (b[3] - b[1]) for _, _, b in loaded.values())
    target_h = max(1, int(round(min(size * (1 - 2 * args.pad_y), size * (1 - 2 * args.pad_x) / max_aspect))))
    top = (size - target_h) // 2
    out_dir = Path(args.out_dir)
    report = {"size": size, "target_top": top, "target_bottom": top + target_h, "target_height": target_h, "views": {}}
    panels = {}
    for v in VIEWS:
        img, mask, b = loaded[v]
        cw, chh = b[2] - b[0], b[3] - b[1]
        scale = target_h / chh
        nw = min(size, max(1, int(round(cw * scale))))
        part = resize(crop(img, b), nw, target_h)
        px0 = (size - nw) // 2
        canvas = Image(size, size, 3, bytearray(b"\xff" * (size * size * 3)))
        for y in range(target_h):
            o = ((top + y) * size + px0) * 3
            canvas.px[o:o + nw * 3] = part.px[y * nw * 3:(y + 1) * nw * 3]
        panels[v] = canvas
        out_path = out_dir / f"{args.prefix}_{v}.png"
        if args.transparent:
            a_src = Image(img.w, img.h, 1, bytearray(0 if m else 255 for m in mask))
            alpha = resize(crop(a_src, b), nw, target_h)
            rgba = bytearray(size * size * 4)
            for i in range(size * size):
                rgba[i * 4:i * 4 + 3] = canvas.px[i * 3:i * 3 + 3]
            for y in range(target_h):
                for x in range(nw):
                    rgba[((top + y) * size + px0 + x) * 4 + 3] = alpha.px[y * nw + x]
            write_png(out_path, Image(size, size, 4, rgba))
        else:
            write_png(out_path, canvas)
        report["views"][v] = {"path": str(out_path), "source_bbox": list(b),
                              "final_bbox": [px0, top, px0 + nw, top + target_h], "scale": round(scale, 4)}
    strip = Image(size * 4, size, 3, bytearray(b"\xff" * (size * 4 * size * 3)))
    for k, v in enumerate(VIEWS):
        for y in range(size):
            o = (y * size * 4 + k * size) * 3
            strip.px[o:o + size * 3] = panels[v].px[y * size * 3:(y + 1) * size * 3]
    for frac in GUIDE_FRACS:
        y = min(size - 1, int(round(top + frac * target_h)))
        for yy in (y, min(size - 1, y + 1)):
            for x in range(size * 4):
                strip.px[(yy * size * 4 + x) * 3:(yy * size * 4 + x) * 3 + 3] = b"\xcd\xd2\xff"
    for k in range(1, 4):
        for y in range(size):
            o = (y * size * 4 + k * size) * 3
            strip.px[o:o + 6] = b"\xeb" * 6
    check = Path(args.check_strip) if args.check_strip else out_dir / f"{args.prefix}_align_check.png"
    sw = min(1600, size * 4)
    write_png(check, resize(strip, sw, sw // 4))
    report["check_strip"] = str(check)
    print(json.dumps(report, indent=2))
    return 0


def cmd_check(args) -> int:
    rows = {}
    sizes = set()
    fails = []
    for v in VIEWS:
        img, _, b = load_view(Path(getattr(args, v)), args.bg_threshold)
        sizes.add((img.w, img.h))
        rows[v] = {"top": b[1], "bottom": b[3], "left": b[0], "right": b[2], "size": [img.w, img.h]}
        if b[0] == 0 or b[1] == 0 or b[2] == img.w or b[3] == img.h:
            fails.append(f"{v}: subject touches the canvas edge (cropped limb, or background not white)")
    if len(sizes) != 1:
        fails.append(f"views differ in size: {sorted(sizes)}")
    for edge in ("top", "bottom"):
        vals = [rows[v][edge] for v in VIEWS]
        if max(vals) - min(vals) > args.tolerance:
            fails.append(f"{'crown' if edge == 'top' else 'foot baseline'} rows differ by {max(vals) - min(vals)} px "
                         f"(> {args.tolerance}): " + ", ".join(f"{v}={rows[v][edge]}" for v in VIEWS))
    print(json.dumps({"views": rows, "tolerance_px": args.tolerance, "failures": fails}, indent=2))
    for f in fails:
        print(f"FAIL: {f}", file=sys.stderr)
    return 1 if fails else 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Align or check four orthographic turnaround views (stdlib only).")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("align", "check"):
        p = sub.add_parser(name)
        for v in ("front", "back", "left", "right"):
            p.add_argument(f"--{v}", required=True, help=f"{v} view PNG")
        p.add_argument("--bg-threshold", type=int, default=12,
                       help="Max per-channel distance from 255 treated as exterior background (default 12; 45-60 removes a faint floor shadow)")
    a = sub.choices["align"]
    a.add_argument("--out-dir", required=True)
    a.add_argument("--prefix", default="subject_tpose")
    a.add_argument("--size", type=int, default=1024)
    a.add_argument("--pad-x", type=float, default=0.03, help="Min left/right margin fraction")
    a.add_argument("--pad-y", type=float, default=0.08, help="Min top/bottom margin fraction")
    a.add_argument("--transparent", action="store_true", help="Write RGBA with the exterior background transparent")
    a.add_argument("--check-strip", help="Path for the 4-panel guide strip (default <out-dir>/<prefix>_align_check.png)")
    sub.choices["check"].add_argument("--tolerance", type=int, default=2, help="Allowed crown/baseline drift in px (default 2)")
    args = ap.parse_args(argv)
    try:
        return cmd_align(args) if args.cmd == "align" else cmd_check(args)
    except InputError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
