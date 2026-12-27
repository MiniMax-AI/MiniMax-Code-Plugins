#!/usr/bin/env python3
# Adapted from Pixel Barista (MIT), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, scripts/pixel_layer_utils.py. Licence notice: NOTICE.md in this skill's folder.
"""Pixel water and 2.5D layer toolkit: stdlib PNG IO, guarded EDT, layer encoders, reference renderers.

Library: read_png / load_rgb / load_rgba / save_png (8-bit, non-interlaced PNG), edt_2d, encode_walk_sdf,
encode_depth_v2, extract_walk_polygons, flood_bg_extract, close_mask, point_in_poly, in_ellipse, bayer2,
px_hash, render_water_frame (the reference every engine port is compared against) and composite_actor
(the reference depth-occlusion rule).

  python3 scripts/pixel_layer_utils.py grid <scene.png> <out.png> [--scale 2]
  python3 scripts/pixel_layer_utils.py qa-water <base_clean.png> <water.png> <out.png> [--crop X0 Y0 X1 Y1] [water options]
  python3 scripts/pixel_layer_utils.py frame <base_clean.png> <water.png> <out.png> --t SEC [water options]
  python3 scripts/pixel_layer_utils.py occlude <base.png> <depth.png> <actor.png> <out.png> --at X Y --depth D [--npc]
  python3 scripts/pixel_layer_utils.py check-water <water.png> [--size 640x360]
  python3 scripts/pixel_layer_utils.py compare <a.png> <b.png> [--min-identical 100] [--tolerance 0] [--mask water.png] [--diff-out d.png]
  python3 scripts/pixel_layer_utils.py encode-walk <walk_binary.png> <out.png>
  python3 scripts/pixel_layer_utils.py nav-polys <walk.png> <out.json> [--cell 4]

Water options: --calm-fps 7 --fast-fps 9 --coast-tangent X Y --creek-flow X Y --rapid-flow X Y.
Exit 0 pass, 1 failed check, 2 usage error or unreadable input. Stdlib only.
"""
from __future__ import annotations

import argparse
from collections import deque
import json
import math
from pathlib import Path
import struct
import sys
from typing import Callable
import zlib

DEFAULT_W, DEFAULT_H = 640, 360
WTYPES = (0, 32, 96, 128, 192, 224, 255)

# Default mountain/creek/waterfall palette
FOAM_HI = (232, 246, 245)
FOAM_MID = (184, 224, 220)
AQUA_STRM = (132, 194, 190)
AQUA_DEEP = (86, 154, 158)

# Default coastal ocean/swash palette
SEA_FOAM_HI = (224, 240, 236)
SEA_FOAM_MID = (188, 222, 214)
AQUA_SWSH = (128, 186, 170)
CAUST_HI = (146, 202, 186)
CAUST_SPK = (202, 232, 226)
WET_SAND = (204, 170, 120)
WET_SAND2 = (224, 192, 140)

XRAY_TINT = (132, 228, 216)

PNG_SIG = b"\x89PNG\r\n\x1a\n"


class PngError(ValueError):
    pass


def _unfilter(raw: bytes, w: int, h: int, bpp: int) -> bytearray:
    stride = w * bpp
    if len(raw) != h * (stride + 1):
        raise PngError(f"image data is {len(raw)} bytes, expected {h * (stride + 1)}")
    out = bytearray(h * stride)
    prev = bytearray(stride)
    for y in range(h):
        ft = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1 : (y + 1) * (stride + 1)])
        if ft == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif ft == 2:
            line = bytearray((a + b) & 255 for a, b in zip(line, prev))
        elif ft == 3:
            for i in range(stride):
                left = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 255
        elif ft == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pred = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pred) & 255
        elif ft != 0:
            raise PngError(f"row {y}: unknown filter type {ft}")
        out[y * stride : (y + 1) * stride] = line
        prev = line
    return out


def read_png(path: Path | str) -> tuple[int, int, int, bytearray]:
    """Decode an 8-bit non-interlaced PNG (grey, grey+alpha, RGB, RGBA, palette) to (w, h, channels, pixels).

    channels is 4 when the file carries alpha (alpha channel or tRNS), else 3. Anything else raises PngError.
    """
    path = Path(path)
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise PngError(f"{path}: cannot read ({exc.strerror})") from None
    if data[:8] != PNG_SIG:
        raise PngError(f"{path}: not a PNG file")
    pos, ihdr, plte, trns, idat = 8, None, None, None, []
    while True:
        if pos + 12 > len(data):
            raise PngError(f"{path}: truncated before IEND")
        length, ctype = struct.unpack(">I4s", data[pos : pos + 8])
        body = data[pos + 8 : pos + 8 + length]
        crc = data[pos + 8 + length : pos + 12 + length]
        if len(body) != length or len(crc) != 4:
            raise PngError(f"{path}: truncated {ctype!r} chunk")
        if zlib.crc32(ctype + body) != struct.unpack(">I", crc)[0]:
            raise PngError(f"{path}: CRC mismatch in {ctype.decode('latin-1')} chunk (corrupt file)")
        pos += 12 + length
        if ctype == b"IHDR":
            if length != 13:
                raise PngError(f"{path}: bad IHDR")
            ihdr = struct.unpack(">IIBBBBB", body)
        elif ctype == b"PLTE":
            plte = body
        elif ctype == b"tRNS":
            trns = body
        elif ctype == b"IDAT":
            idat.append(body)
        elif ctype == b"IEND":
            break
        elif not ctype[0] & 0x20:
            raise PngError(f"{path}: unsupported critical chunk {ctype.decode('latin-1')}")
    if ihdr is None or not idat:
        raise PngError(f"{path}: missing IHDR or IDAT")
    w, h, depth, color, comp, filt, interlace = ihdr
    if depth != 8:
        raise PngError(f"{path}: bit depth {depth} is not supported; re-save as 8-bit RGB or RGBA")
    if interlace:
        raise PngError(f"{path}: interlaced (Adam7) PNG is not supported; re-save non-interlaced")
    spp = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(color)
    if spp is None or comp or filt or w == 0 or h == 0:
        raise PngError(f"{path}: unsupported PNG header (colour type {color})")
    try:
        raw = zlib.decompress(b"".join(idat))
    except zlib.error as exc:
        raise PngError(f"{path}: corrupt image data ({exc})") from None
    px = _unfilter(raw, w, h, spp)
    n = w * h
    if color == 6:
        return w, h, 4, px
    if color == 2:
        if trns is None:
            return w, h, 3, px
        key = tuple(struct.unpack(">HHH", trns[:6]))
        out = bytearray(n * 4)
        for i in range(n):
            r, g, b = px[i * 3], px[i * 3 + 1], px[i * 3 + 2]
            out[i * 4 : i * 4 + 4] = bytes((r, g, b, 0 if (r, g, b) == key else 255))
        return w, h, 4, out
    if color == 3:
        if plte is None:
            raise PngError(f"{path}: palette image without PLTE")
        pal = [tuple(plte[i : i + 3]) for i in range(0, len(plte) - 2, 3)]
        alpha = list(trns or b"") + [255] * (256 - len(trns or b""))
        if max(px) >= len(pal):
            raise PngError(f"{path}: palette index out of range")
        ch = 4 if trns else 3
        out = bytearray(n * ch)
        for i, k in enumerate(px):
            out[i * ch : i * ch + 3] = bytes(pal[k])
            if ch == 4:
                out[i * 4 + 3] = alpha[k]
        return w, h, ch, out
    if color == 4:
        out = bytearray(n * 4)
        for i in range(n):
            v, a = px[i * 2], px[i * 2 + 1]
            out[i * 4 : i * 4 + 4] = bytes((v, v, v, a))
        return w, h, 4, out
    key = struct.unpack(">H", trns[:2])[0] if trns else None
    ch = 4 if key is not None else 3
    out = bytearray(n * ch)
    for i, v in enumerate(px):
        out[i * ch : i * ch + 3] = bytes((v, v, v))
        if ch == 4:
            out[i * 4 + 3] = 0 if v == key else 255
    return w, h, ch, out


def read_image(path: Path | str, channels: int) -> tuple[int, int, bytearray]:
    """Read a PNG as RGB (channels=3, alpha dropped) or RGBA (channels=4, alpha 255 when absent)."""
    w, h, ch, px = read_png(path)
    if ch == channels:
        return w, h, px
    n = w * h
    out = bytearray(n * channels)
    if channels == 3:
        for i in range(n):
            out[i * 3 : i * 3 + 3] = px[i * 4 : i * 4 + 3]
    else:
        for i in range(n):
            out[i * 4 : i * 4 + 4] = px[i * 3 : i * 3 + 3] + b"\xff"
    return w, h, out


def _load(path: Path | str, channels: int, w: int | None, h: int | None) -> bytearray:
    iw, ih, px = read_image(path, channels)
    if (w is not None and iw != w) or (h is not None and ih != h):
        raise PngError(f"{path}: expected {w}x{h}, got {iw}x{ih}")
    return px


def load_rgb(path: Path | str, w: int | None = DEFAULT_W, h: int | None = DEFAULT_H) -> bytearray:
    return _load(path, 3, w, h)


def load_rgba(path: Path | str, w: int | None = DEFAULT_W, h: int | None = DEFAULT_H) -> bytearray:
    return _load(path, 4, w, h)



def encode_walk_sdf(walk_rgb: bytearray, w: int = DEFAULT_W, h: int = DEFAULT_H) -> bytearray:
    """Turn a binary walk map R channel (0/255) into the signed distance field contract (0.5 px steps).

    Contract (100% backwards-compatible with R >= 128 walkable check):
      R >= 128 -> walkable, dist_in  = (R - 128) * 0.5 px (0.0 .. 63.5px inside walkable)
      R <  128 -> blocked,  dist_out = (128 - R) * 0.5 px (0.5 .. 64.0px inside obstacle)
      G        -> elev_z * 4 (preserved bit-for-bit)
      B        -> surface material ID (preserved bit-for-bit)
    """
    n = w * h
    walkable = [walk_rgb[i * 3] >= 128 for i in range(n)]
    blocked = [not v for v in walkable]
    dist_in = edt_2d(blocked, w=w, h=h, max_dist=63.5)
    dist_out = edt_2d(walkable, w=w, h=h, max_dist=64.0)
    out = bytearray(walk_rgb)
    for i in range(n):
        if walkable[i]:
            r = 128 + int(round(dist_in[i] * 2.0))
            out[i * 3] = 255 if r > 255 else (128 if r < 128 else r)
        else:
            r = 128 - int(round(dist_out[i] * 2.0))
            out[i * 3] = 0 if r < 0 else (127 if r > 127 else r)
    return out


def encode_depth_v2(
    depth_rgba: bytearray,
    canopy_mask: list[bool] | None = None,
    soft_mask: list[bool] | None = None,
    exact_depth: list[float] | None = None,
    w: int = DEFAULT_W,
    h: int = DEFAULT_H,
) -> bytearray:
    """Encode a depth map RGBA to the depth contract (1 px depth parity bit + G occluder tag).

    Contract:
      R = floor(D / 2)               (0..255 coarse depth, backwards-compatible)
      G = 0   -> hard solid occluder (walls, stone rails, pillars, props -> full discard)
          128 -> overhead canopy/eave (tall trees, pavilion roofs -> 2x2 Bayer player X-ray silhouette)
          255 -> soft ankle foliage  (reeds, knee-high bushes)
      B = (floor(D) & 1) * 255       (1px exact parity bit -> true_D = R*2 + (B>127 ? 1 : 0))
      A = 255 occluder / 0 walkable floor
    """
    out = bytearray(depth_rgba)
    n = w * h
    for i in range(n):
        o = i * 4
        if out[o + 3] <= 128:
            out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0
            continue
        if exact_depth is not None and exact_depth[i] > 0.0:
            d_int = max(1, min(511, int(round(exact_depth[i]))))
        else:
            # Preserve existing depth value (255 -> 511 always-in-front foreground)
            r_old = out[o]
            b_old = out[o + 2]
            if r_old >= 255:
                d_int = 511
            else:
                # Already encoded (B is 0 or 255 and differs from R): preserve parity
                parity = 1 if (b_old == 255 and r_old != 255) else 0
                d_int = min(510, r_old * 2 + parity)
        out[o] = min(255, d_int >> 1)
        if canopy_mask is not None and canopy_mask[i]:
            out[o + 1] = 128
        elif soft_mask is not None and soft_mask[i]:
            out[o + 1] = 255
        else:
            out[o + 1] = 0
        out[o + 2] = 255 if (d_int & 1) else 0
        out[o + 3] = 255
    return out


def _rdp_simplify(pts: list[tuple[float, float]], eps: float) -> list[tuple[float, float]]:
    if len(pts) <= 3:
        return pts
    ax, ay = pts[0]
    bx, by = pts[-1]
    dx, dy = bx - ax, by - ay
    denom = math.hypot(dx, dy)
    max_d = -1.0
    idx = 0
    for i in range(1, len(pts) - 1):
        px, py = pts[i]
        d = math.hypot(px - ax, py - ay) if denom < 1e-6 else abs(dy * px - dx * py + bx * ay - by * ax) / denom
        if d > max_d:
            max_d = d
            idx = i
    if max_d > eps:
        left = _rdp_simplify(pts[: idx + 1], eps)
        right = _rdp_simplify(pts[idx:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def extract_walk_polygons(
    walk_rgb: bytearray,
    cell: int = 4,
    eps: float = 2.5,
    min_area: float = 120.0,
    w: int = DEFAULT_W,
    h: int = DEFAULT_H,
) -> list[list[list[int]]]:
    """Extract simplified walkable boundary loops (outer & hole polygons) for engine navigation or collision polygons."""
    gw, gh = w // cell, h // cell
    grid = [[False] * gw for _ in range(gh)]
    for gy in range(gh):
        sy = min(h - 1, gy * cell + cell // 2)
        row = sy * w
        for gx in range(gw):
            sx = min(w - 1, gx * cell + cell // 2)
            if walk_rgb[(row + sx) * 3] >= 128:
                grid[gy][gx] = True

    # Collect directed boundary edges around occupied grid cells (CCW outer, CW holes)
    edges: dict[tuple[int, int], list[tuple[int, int]]] = {}

    def add_edge(p0: tuple[int, int], p1: tuple[int, int]) -> None:
        edges.setdefault(p0, []).append(p1)

    for gy in range(gh):
        for gx in range(gw):
            if not grid[gy][gx]:
                continue
            if gy == 0 or not grid[gy - 1][gx]:
                add_edge((gx, gy), (gx + 1, gy))
            if gx == gw - 1 or not grid[gy][gx + 1]:
                add_edge((gx + 1, gy), (gx + 1, gy + 1))
            if gy == gh - 1 or not grid[gy + 1][gx]:
                add_edge((gx + 1, gy + 1), (gx, gy + 1))
            if gx == 0 or not grid[gy][gx - 1]:
                add_edge((gx, gy + 1), (gx, gy))

    loops: list[list[list[int]]] = []
    while edges:
        start = next(iter(edges))
        nxt = edges[start].pop()
        if not edges[start]:
            del edges[start]
        loop = [start, nxt]
        cur = nxt
        guard = 0
        while cur != start and cur in edges and guard < 20000:
            guard += 1
            cands = edges[cur]
            nx = cands.pop()
            if not cands:
                del edges[cur]
            loop.append(nx)
            cur = nx
        if len(loop) < 4:
            continue
        pts = [(p[0] * cell, p[1] * cell) for p in loop[:-1]]
        # Signed shoelace area
        area = 0.0
        for i in range(len(pts)):
            x1, y1 = pts[i]
            x2, y2 = pts[(i + 1) % len(pts)]
            area += x1 * y2 - x2 * y1
        if abs(area) * 0.5 < min_area:
            continue
        # Simplify closed loop by splitting at farthest vertex
        simp = _rdp_simplify(pts + [pts[0]], eps)[:-1]
        if len(simp) >= 3:
            loops.append([[int(round(px)), int(round(py))] for px, py in simp])
    return loops


def save_png(buf: bytes | bytearray, w: int, h: int, channels: int, out_path: Path | str, scale: int = 1) -> None:
    """Write an 8-bit RGB (channels=3) or RGBA (channels=4) PNG, nearest-neighbour upscaled by `scale`."""
    if len(buf) != w * h * channels or channels not in (3, 4):
        raise ValueError(f"buffer is {len(buf)} bytes, expected {w}x{h}x{channels}")
    stride = w * channels
    rows = []
    for y in range(h):
        line = bytes(buf[y * stride : (y + 1) * stride])
        if scale > 1:
            line = b"".join(line[i : i + channels] * scale for i in range(0, stride, channels))
        rows.extend([b"\x00" + line] * max(1, scale))

    def chunk(tag: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body))

    s = max(1, scale)
    ihdr = struct.pack(">IIBBBBB", w * s, h * s, 8, 6 if channels == 4 else 2, 0, 0, 0)
    Path(out_path).write_bytes(PNG_SIG + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))


def rgb_at(img: bytearray, x: int, y: int, w: int = DEFAULT_W) -> tuple[int, int, int]:
    i = (y * w + x) * 3
    return img[i], img[i + 1], img[i + 2]


def bayer2(x: int, y: int) -> float:
    ix = x & 1
    iy = y & 1
    if iy == 0:
        return 0.0 if ix == 0 else 0.5
    return 0.75 if ix == 0 else 0.25


def px_hash(x: int, y: int) -> float:
    p3x = (x * 0.1031) % 1.0
    p3y = (y * 0.1031) % 1.0
    p3z = (x * 0.1031) % 1.0
    d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33)
    p3x += d
    p3y += d
    p3z += d
    return ((p3x + p3y) * p3z) % 1.0


def point_in_poly(x: float, y: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-9) + xi):
            inside = not inside
        j = i
    return inside


def in_ellipse(x: float, y: float, cx: float, cy: float, rx: float, ry: float) -> bool:
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0


def edt_2d(seed_mask: list[bool], w: int = DEFAULT_W, h: int = DEFAULT_H, max_dist: float = 64.0) -> list[float]:
    """Guarded Felzenszwalb 2D Euclidean Distance Transform (safe on empty rows/all-False masks)."""
    INF = 1e9
    g = [INF] * (w * h)
    for x in range(w):
        d = INF
        for y in range(h):
            idx = y * w + x
            d = 0.0 if seed_mask[idx] else min(INF, d + 1.0)
            g[idx] = d * d if d < 1e4 else INF
        d = INF
        for y in range(h - 1, -1, -1):
            idx = y * w + x
            d = 0.0 if seed_mask[idx] else min(INF, d + 1.0)
            d2 = d * d if d < 1e4 else INF
            if d2 < g[idx]:
                g[idx] = d2

    out = [max_dist] * (w * h)
    v = [0] * w
    z = [0.0] * (w + 1)
    for y in range(h):
        row = y * w
        k = -1
        for q in range(w):
            fq = g[row + q]
            if fq >= INF * 0.5:
                continue
            if k < 0:
                k = 0
                v[0] = q
                z[0] = -1e18
                z[1] = 1e18
                continue
            while True:
                r = v[k]
                s = ((fq + q * q) - (g[row + r] + r * r)) / (2.0 * (q - r))
                if s <= z[k]:
                    k -= 1
                    if k < 0:
                        k = 0
                        v[0] = q
                        z[0] = -1e18
                        z[1] = 1e18
                        break
                else:
                    k += 1
                    v[k] = q
                    z[k] = s
                    z[k + 1] = 1e18
                    break
        if k < 0:
            continue
        p = 0
        for q in range(w):
            while z[p + 1] < q:
                p += 1
            r = v[p]
            out[row + q] = min(max_dist, math.sqrt((q - r) * (q - r) + g[row + r]))
    return out


def flood_bg_extract(
    img: bytearray,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    bg_fn: Callable[[int, int, int], bool],
    w: int = DEFAULT_W,
    h: int = DEFAULT_H,
) -> list[bool]:
    """Flood-fill floor/background from outer box perimeter, returning 1px-crisp foreground mask."""
    x0 = max(0, x0)
    y0 = max(0, y0)
    x1 = min(w, x1)
    y1 = min(h, y1)
    bw = x1 - x0
    bh = y1 - y0
    is_bg = [False] * (bw * bh)
    q: deque[tuple[int, int]] = deque()

    def try_seed(lx: int, ly: int) -> None:
        idx = ly * bw + lx
        if is_bg[idx]:
            return
        r, g, b = rgb_at(img, x0 + lx, y0 + ly, w)
        if bg_fn(r, g, b):
            is_bg[idx] = True
            q.append((lx, ly))

    for lx in range(bw):
        try_seed(lx, 0)
        try_seed(lx, bh - 1)
    for ly in range(bh):
        try_seed(0, ly)
        try_seed(bw - 1, ly)

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < bw and 0 <= ny < bh:
                try_seed(nx, ny)

    fg = [False] * (w * h)
    for ly in range(bh):
        row_out = (y0 + ly) * w + x0
        row_in = ly * bw
        for lx in range(bw):
            if not is_bg[row_in + lx]:
                fg[row_out + lx] = True
    return fg


def close_mask(mask: list[bool], x0: int, y0: int, x1: int, y1: int, w: int = DEFAULT_W, h: int = DEFAULT_H) -> list[bool]:
    """1px morphological closing inside [x0..x1, y0..y1] to seal single-pixel pinholes."""
    d = mask[:]
    for y in range(max(1, y0), min(h - 1, y1)):
        row = y * w
        for x in range(max(1, x0), min(w - 1, x1)):
            idx = row + x
            if not mask[idx]:
                if mask[idx - 1] or mask[idx + 1] or mask[idx - w] or mask[idx + w]:
                    d[idx] = True
    out = d[:]
    for y in range(max(1, y0), min(h - 1, y1)):
        row = y * w
        for x in range(max(1, x0), min(w - 1, x1)):
            idx = row + x
            if d[idx] and not mask[idx]:
                if not (d[idx - 1] and d[idx + 1] and d[idx - w] and d[idx + w]):
                    out[idx] = False
    return out


def render_water_frame(
    clean_base: bytearray,
    water_map: bytearray,
    t_sec: float,
    w: int = DEFAULT_W,
    h: int = DEFAULT_H,
    calm_fps: float = 7.0,
    fast_fps: float = 9.0,
    coast_tangent: tuple[float, float] = (0.8944, -0.4472),
    creek_flow_dir: tuple[float, float] = (-0.8944, 0.4472),
    rapid_flow_dir: tuple[float, float] = (0.65, 0.76),
) -> bytearray:
    """Reference water renderer: every engine port must match it at the same quantised time."""
    out = bytearray(clean_base)
    t7 = math.floor(t_sec * calm_fps) / calm_fps
    t9 = math.floor(t_sec * fast_fps) / fast_fps
    t3 = math.floor(t_sec * 3.0) / 3.0  # 3 FPS mirror-pond cadence

    ct_len = math.hypot(*coast_tangent) or 1.0
    ctx, cty = coast_tangent[0] / ct_len, coast_tangent[1] / ct_len
    cnx, cny = -cty, ctx

    cf_len = math.hypot(*creek_flow_dir) or 1.0
    cfx, cfy = creek_flow_dir[0] / cf_len, creek_flow_dir[1] / cf_len
    cbx, cby = cfy, -cfx

    rf_len = math.hypot(*rapid_flow_dir) or 1.0
    rfx, rfy = rapid_flow_dir[0] / rf_len, rapid_flow_dir[1] / rf_len
    rpx, rpy = rfy, -rfx

    for y in range(h):
        row = y * w
        for x in range(w):
            i = (row + x) * 3
            wt = water_map[i]
            if wt < 16:
                continue
            bay = bayer2(x, y)
            col: tuple[int, int, int] | None = None

            if wt >= 240:
                h_above = water_map[i + 1] * 0.4
                edge_d = water_map[i + 2] * 0.25
                y_fast = y - math.floor(t9 * 48.0)
                y_mid = y - math.floor(t9 * 30.0)
                y_slow = y - math.floor(t9 * 18.0)
                jet1 = math.sin(x * 0.72 + math.sin(x * 0.19) * 1.4) * 0.55 + math.sin(y_fast * 0.11 + x * 0.37) * 0.45
                jet2 = math.sin(x * 0.44 + 1.7) * 0.50 + math.sin(y_mid * 0.085 - x * 0.21) * 0.50
                droplet = math.sin(x * 1.15 + y_fast * 0.24) * math.cos(x * 0.63 - y_slow * 0.16)
                splash_wob = math.sin(x * 0.32 + t9 * 6.5) * 2.3 + math.cos(x * 0.78 - t9 * 8.5) * 1.3
                if h_above < 6.5 + splash_wob:
                    col = FOAM_HI if (h_above < 3.6 + splash_wob * 0.65 or droplet > 0.12) else FOAM_MID
                elif edge_d < 1.7 and (jet2 > -0.10 or droplet > 0.20):
                    col = FOAM_HI if jet1 > 0.25 else FOAM_MID
                elif jet1 > 0.52 or (jet1 > 0.28 and droplet > 0.35):
                    col = FOAM_HI
                elif jet2 > 0.22 or (jet1 > 0.05 and bay < 0.5):
                    col = FOAM_MID
                elif jet2 > -0.28 + bay * 0.35:
                    col = AQUA_STRM
                else:
                    col = AQUA_DEEP

            elif wt >= 210:
                u_rap = x * rfx + y * rfy - math.floor(t9 * 32.0)
                v_rap = x * rpx + y * rpy
                f1 = math.sin(u_rap * 0.18 + math.sin(v_rap * 0.42) * 1.6) * 0.55 + math.cos(v_rap * 0.68 - u_rap * 0.12) * 0.45
                f2 = math.sin(x * 0.62 + y * 0.55 - t9 * 10.0) * math.cos(x * 0.48 - y * 0.72)
                if f1 > 0.35 or (f1 > 0.05 and f2 > 0.25):
                    col = FOAM_HI if (f1 > 0.62 or f2 > 0.48) else FOAM_MID
                elif f1 > -0.15 + bay * 0.35:
                    col = AQUA_STRM
                else:
                    col = AQUA_DEEP

            elif 80 <= wt <= 150:
                is_creek = wt >= 112
                sdf = (water_map[i + 1] - 64.0) * 0.5
                plunge_d = water_map[i + 2] * 0.25
                u_flow = (x * cfx + y * cfy) if is_creek else (-x * 0.6 + y * 0.8)
                v_bank = (x * cbx + y * cby) if is_creek else (x * 0.8 + y * 0.6)
                ring1 = 3.0 + ((t7 * 0.75) % 1.0) * 14.0
                ring2 = 3.0 + ((t7 * 0.75 + 0.5) % 1.0) * 14.0
                wob = math.sin(x * 0.24 + y * 0.18 + t7 * 5.0) * 2.2
                shore_ring = 1.4 + ((t7 * 0.40 + u_flow * 0.014) % 1.0) * 3.2
                edge_mod = math.sin(u_flow * 0.24 - t7 * 2.8) * 0.65 + math.cos(v_bank * 0.31 + t7 * 1.6) * 0.35

                is_calm_lake = (not is_creek) and plunge_d >= 52.0
                if is_calm_lake:
                    # Mirror pond (calm lake): 3 FPS, mostly still glass, sparse glints
                    br, bg, bb = clean_base[i], clean_base[i + 1], clean_base[i + 2]
                    edge_pond = math.sin(x * 0.22 - t3 * 1.1) * 0.6 + math.cos(y * 0.28 + t3 * 0.8) * 0.4
                    if sdf < 1.25 and edge_pond > 0.68:
                        col = (min(255, br + 18), min(255, bg + 24), min(255, bb + 22))
                    else:
                        if sdf > 2.8:
                            ly = y * 0.68 + math.sin(x * 0.055 + t3 * 0.45) * 1.15
                            lx = x * 0.11 - t3 * 0.65 + math.sin(y * 0.21) * 1.4
                            cg = math.sin(ly) * (0.5 + 0.5 * math.sin(lx)) * math.cos(x * 0.042 - y * 0.075 + t3 * 0.35)
                            if cg > 0.945:
                                if cg > 0.978 and px_hash(x, y) > 0.55:
                                    col = (min(255, br + 44), min(255, bg + 54), min(255, bb + 50))
                                else:
                                    col = (min(255, br + 20), min(255, bg + 28), min(255, bb + 25))
                        if col is None:
                            # Still glass; 3 FPS +/-1 px shimmer only on dark bank reflections or a rare breeze band
                            is_refl = (1.2 <= sdf < 18.0) and ((br + bg + bb) < 260)
                            breeze = math.sin(y * 0.34 - t3 * 0.95 + math.sin(x * 0.06 + t3 * 0.3) * 1.6)
                            dx = 0
                            if is_refl:
                                dx = 1 if breeze > 0.78 else (-1 if breeze < -0.82 else 0)
                            elif sdf >= 3.0 and breeze > 0.92:
                                dx = 1
                            if dx != 0:
                                sx = max(0, min(w - 1, x + dx))
                                si = (row + sx) * 3
                                if water_map[si] == wt:
                                    col = (clean_base[si], clean_base[si + 1], clean_base[si + 2])
                elif (not is_creek) and plunge_d < 4.5 + wob * 0.6:
                    col = FOAM_HI if plunge_d < 2.5 + wob * 0.4 else FOAM_MID
                elif (not is_creek) and plunge_d < 22.0 and (abs(plunge_d - ring1) < 1.05 or abs(plunge_d - ring2) < 0.95) and math.sin(x * 0.35 + y * 0.25) > -0.15:
                    col = FOAM_MID if plunge_d < 13.0 else AQUA_STRM
                elif sdf < 1.15 and edge_mod > 0.18:
                    col = FOAM_MID if ((not is_creek) and edge_mod > 0.55) else AQUA_STRM
                elif abs(sdf - shore_ring) < 0.60 and sdf < 4.5 and edge_mod > 0.38:
                    col = AQUA_STRM
                else:
                    if is_creek and sdf > 2.2:
                        s_v = v_bank * 0.52 + math.sin(u_flow * 0.06 - t7 * 1.4) * 1.2
                        s_u = u_flow * 0.12 - t7 * 2.8 + math.sin(v_bank * 0.20) * 1.5
                        sv = math.sin(s_v) * (0.55 + 0.45 * math.sin(s_u))
                        if sv > 0.87:
                            col = FOAM_MID if sv > 0.94 else AQUA_STRM
                    elif (not is_creek) and sdf > 3.0:
                        if math.sin(plunge_d * 0.55 - t7 * 3.2) * math.cos(x * 0.14 + y * 0.12) > 0.84:
                            col = AQUA_STRM
                    if col is None:
                        rip = (
                            math.sin(u_flow * 0.26 - t7 * 4.2 + math.sin(v_bank * 0.18) * 1.6)
                            if is_creek
                            else math.sin(plunge_d * 0.45 - t7 * 3.8 + x * 0.08)
                        )
                        dx = (-1 if rip > 0.58 else (1 if rip < -0.58 else 0)) if is_creek else (1 if rip > 0.62 else (-1 if rip < -0.62 else 0))
                        sx = max(0, min(w - 1, x + dx))
                        si = (row + sx) * 3
                        if water_map[si] == wt:
                            col = (clean_base[si], clean_base[si + 1], clean_base[si + 2])

            else:
                sdf = (water_map[i + 1] - 64.0) * 0.5
                obs_d = water_map[i + 2] * 0.25
                u = x * ctx + y * cty
                v_perp = x * cnx + y * cny
                wiggle = math.sin(u * 0.048 + t7 * 0.85) * 2.1 + math.sin(u * 0.125 - t7 * 0.55) * 1.05
                raw_phase = (t7 * 0.21 + math.sin(u * 0.018) * 0.07) % 1.0
                if raw_phase < 0.38:
                    s = raw_phase / 0.38
                    surge = 1.0 - (1.0 - s) * (1.0 - s)
                elif raw_phase < 0.50:
                    surge = 1.0 - (raw_phase - 0.38) * 0.4
                else:
                    s = (raw_phase - 0.50) / 0.50
                    surge = 0.95 * (1.0 - s * s * (3.0 - 2.0 * s))
                edge_sdf = 2.5 - surge * 9.7 + wiggle
                wet_edge = -8.0 + wiggle * 0.65
                p2 = (t7 * 0.21 + 0.48 + math.sin(u * 0.024) * 0.06) % 1.0
                crest2_sdf = 34.0 - p2 * 33.0 + wiggle * 1.15
                p3 = (t7 * 0.21 + 0.14 + math.sin(u * 0.020) * 0.05) % 1.0
                crest3_sdf = 68.0 - p3 * 44.0 + wiggle * 1.3
                lace_val = (
                    math.sin((x + math.floor(t7 * 2.5)) * 0.42 + y * 0.28)
                    + math.cos(x * 0.26 - (y + math.floor(t7 * 2.0)) * 0.48)
                ) * 0.5

                if wt < 64:
                    if sdf >= edge_sdf:
                        db = sdf - edge_sdf
                        if db < 1.85:
                            col = SEA_FOAM_HI
                        elif db < 3.6 and lace_val > -0.1 + bay * 0.5:
                            col = SEA_FOAM_MID
                        elif db < 5.2 and lace_val > 0.38:
                            col = SEA_FOAM_HI
                        else:
                            col = AQUA_SWSH
                    elif sdf >= wet_edge:
                        dry_t = (edge_sdf - sdf) / max(1.0, edge_sdf - wet_edge)
                        if dry_t < 0.55 + bay * 0.22:
                            col = WET_SAND
                        elif dry_t < 0.85 + bay * 0.18:
                            col = WET_SAND2
                else:
                    dist_edge = sdf - edge_sdf
                    d2 = abs(sdf - crest2_sdf)
                    ring_r = 1.4 + ((t7 * 0.45 + u * 0.012) % 1.0) * 4.2
                    if dist_edge < 0.0:
                        col = WET_SAND
                    elif dist_edge < 1.9:
                        col = SEA_FOAM_HI
                    elif dist_edge < 5.5 and lace_val > 0.15 + (dist_edge - 1.9) * 0.12:
                        col = SEA_FOAM_HI if lace_val > 0.48 else SEA_FOAM_MID
                    elif 0.12 < p2 < 0.96 and d2 < 2.1 and ((d2 < 1.15 and lace_val > -0.35) or lace_val > 0.08):
                        col = SEA_FOAM_HI if (d2 < 1.15 and lace_val > -0.35) else SEA_FOAM_MID
                    elif p2 > 0.25 and 0.0 < (sdf - crest2_sdf) < 5.5 and lace_val > 0.45:
                        col = SEA_FOAM_MID
                    elif obs_d < 6.5 and (obs_d < 1.35 or (abs(obs_d - ring_r) < 0.85 and lace_val > -0.10)):
                        col = SEA_FOAM_HI if obs_d < 1.6 else SEA_FOAM_MID
                    elif abs(sdf - crest3_sdf) < 1.15 and lace_val > 0.28:
                        col = CAUST_SPK if lace_val > 0.52 else CAUST_HI
                    else:
                        wave_u = u * 0.085 + math.sin(v_perp * 0.16) * 1.3
                        wave_v = v_perp * 0.48 - t7 * 1.55 + math.sin(u * 0.05) * 1.15
                        w_crest = math.sin(wave_v) * (0.52 + 0.48 * math.sin(wave_u + math.sin(wave_v * 0.35)))
                        w_crest2 = math.sin(v_perp * 0.29 - t7 * 1.05 + u * 0.025) * math.cos(u * 0.068 - t7 * 0.35)
                        if sdf > 5.0 and (w_crest > 0.86 or w_crest2 > 0.82):
                            col = CAUST_SPK if (w_crest > 0.94 and px_hash(x, y) > 0.45) else CAUST_HI
                        else:
                            rip = math.sin(y * 0.32 + t7 * 3.2 + x * 0.07)
                            dx = 1 if rip > 0.55 else (-1 if rip < -0.55 else 0)
                            sx = max(0, min(w - 1, x + dx))
                            si = (row + sx) * 3
                            if 160 <= water_map[si] <= 205:
                                col = (clean_base[si], clean_base[si + 1], clean_base[si + 2])

            if col is not None:
                out[i], out[i + 1], out[i + 2] = col
    return out


def save_4frame_qa_strip(
    clean_base: bytearray,
    water_map: bytearray,
    out_path: Path | str,
    times: tuple[float, float, float, float] = (0.0, 0.5, 1.0, 1.5),
    crop: tuple[int, int, int, int] = (0, 0, DEFAULT_W, DEFAULT_H),
    w: int = DEFAULT_W,
    h: int = DEFAULT_H,
    scale: int = 2,
    **shader_kwargs,
) -> None:
    """Render 2x2 animated QA filmstrip across 4 timestamps and save at crisp nearest-neighbor scale."""
    x0, y0, x1, y1 = crop
    cw, ch = x1 - x0, y1 - y0
    gap = 4
    out_w, out_h = cw * 2 + gap, ch * 2 + gap
    canvas = bytearray([20, 26, 35] * (out_w * out_h))
    frames = [render_water_frame(clean_base, water_map, t, w=w, h=h, **shader_kwargs) for t in times]
    positions = [(0, 0), (cw + gap, 0), (0, ch + gap), (cw + gap, ch + gap)]
    for fr, (ox, oy) in zip(frames, positions):
        for ly in range(ch):
            src_off = ((y0 + ly) * w + x0) * 3
            dst_off = ((oy + ly) * out_w + ox) * 3
            canvas[dst_off : dst_off + cw * 3] = fr[src_off : src_off + cw * 3]
    save_png(canvas, out_w, out_h, 3, out_path, scale=scale)


def composite_actor(
    base: bytearray,
    depth: bytearray,
    sprite: bytearray,
    sw: int,
    sh: int,
    ax: int,
    ay: int,
    actor_depth: float,
    is_player: bool = True,
    w: int = DEFAULT_W,
    h: int = DEFAULT_H,
    xray_tint: tuple[int, int, int] = XRAY_TINT,
) -> bytearray:
    """Reference for shaders/actor_depth_occlude: draw an RGBA sprite with top-left (ax, ay) over an RGB scene.

    A depth pixel occludes when A >= 128 and D = 2R + (B >= 128) > actor_depth. Canopy tags (90 <= G <= 178)
    show the player as a 2x2 checker x-ray (tint mix 0.56, alpha 0.86) where (x ^ y) & 1 == 0; every other
    occluded sprite pixel is dropped. Sprite pixels with alpha < 3 are dropped.
    """
    out = bytearray(base)
    for j in range(sh):
        for i in range(sw):
            so = (j * sw + i) * 4
            sr, sg, sb, sa = sprite[so], sprite[so + 1], sprite[so + 2], sprite[so + 3]
            if sa < 3:
                continue
            x, y = ax + i, ay + j
            if not (0 <= x < w and 0 <= y < h):
                continue
            col, alpha = (sr, sg, sb), sa / 255.0
            do = (y * w + x) * 4
            if depth[do + 3] >= 128 and depth[do] * 2 + (1 if depth[do + 2] >= 128 else 0) > actor_depth:
                if is_player and sa >= 141 and 90 <= depth[do + 1] <= 178 and ((x ^ y) & 1) == 0:
                    col = tuple(c * 0.44 + t * 0.56 for c, t in zip(col, xray_tint))
                    alpha = 0.86
                else:
                    continue
            o = (y * w + x) * 3
            for k in range(3):
                out[o + k] = int(col[k] * alpha + out[o + k] * (1.0 - alpha) + 0.5)
    return out


def check_water_map(water: bytearray, w: int, h: int) -> tuple[list[str], list[str], dict]:
    """Contract check for a water map: R only in WTYPES, G/B zero on dry pixels, at least one water pixel."""
    fails: list[str] = []
    warns: list[str] = []
    counts: dict[int, int] = {}
    stray: list[tuple[int, int, int]] = []
    dry_gb = 0
    calm = 0
    for i in range(w * h):
        r, g, b = water[i * 3], water[i * 3 + 1], water[i * 3 + 2]
        counts[r] = counts.get(r, 0) + 1
        if r not in WTYPES and len(stray) < 5:
            stray.append((i % w, i // w, r))
        if r == 0 and (g or b):
            dry_gb += 1
        if r == 96 and b >= 208:
            calm += 1
    off = sum(c for v, c in counts.items() if v not in WTYPES)
    if off:
        fails.append(f"{off} px with R outside {list(WTYPES)} (first: {stray}); resampled or anti-aliased map")
    if sum(c for v, c in counts.items() if v >= 16) == 0:
        fails.append("no water pixels (every R < 16)")
    if dry_gb:
        warns.append(f"{dry_gb} dry px (R=0) carry nonzero G/B")
    info = {str(k): counts.get(k, 0) for k in WTYPES}
    info["calm_lake_px"] = calm
    return fails, warns, info


def _size(text: str) -> tuple[int, int]:
    try:
        a, b = text.lower().split("x")
        return int(a), int(b)
    except ValueError:
        raise argparse.ArgumentTypeError(f"bad size {text!r}, want WxH") from None


def _water_kwargs(args: argparse.Namespace) -> dict:
    return {
        "calm_fps": args.calm_fps,
        "fast_fps": args.fast_fps,
        "coast_tangent": tuple(args.coast_tangent),
        "creek_flow_dir": tuple(args.creek_flow),
        "rapid_flow_dir": tuple(args.rapid_flow),
    }


def _same_size(paths: list[str], channels: list[int]) -> tuple[int, int, list[bytearray]]:
    bufs, size = [], None
    for p, ch in zip(paths, channels):
        w, h, px = read_image(p, ch)
        if size is not None and (w, h) != size:
            raise PngError(f"{p}: is {w}x{h}, expected {size[0]}x{size[1]} like {paths[0]}")
        size = (w, h)
        bufs.append(px)
    return size[0], size[1], bufs


def scene_depth16_to_v2(scene: bytearray, w: int, h: int) -> tuple[bytearray, list[str]]:
    """pixel-scene-craft 05_depth16 (D = R * 256 + B, G tag, A 255) to this depth contract (D = 2R + (B >= 128))."""
    out = bytearray(w * h * 4)
    fails: list[str] = []
    too_deep = bad_alpha = bad_tag = zero = 0
    for i in range(w * h):
        o = i * 4
        r, g, b, a = scene[o], scene[o + 1], scene[o + 2], scene[o + 3]
        if a == 0:
            continue
        if a != 255:
            bad_alpha += 1
            continue
        d = r * 256 + b
        if d > 510:
            too_deep += 1
        elif d == 0:
            zero += 1
        elif g not in (0, 128, 255):
            bad_tag += 1
        else:
            out[o], out[o + 1], out[o + 2], out[o + 3] = d >> 1, g, 255 if d & 1 else 0, 255
    if too_deep:
        fails.append(f"{too_deep} occluder px have depth over 510, beyond the 9-bit depth contract (split the scene or rebase D)")
    if bad_alpha:
        fails.append(f"{bad_alpha} depth px have alpha other than 0 or 255")
    if zero:
        fails.append(f"{zero} occluder px have depth 0")
    if bad_tag:
        fails.append(f"{bad_tag} occluder px have a G tag outside 0, 128, 255")
    return out, fails


def _from_scene(maps: Path, out_dir: Path) -> int:
    w, h, scene = read_image(maps / "05_depth16.png", 4)
    ww, wh, walk = read_image(maps / "05_walk_nav.png", 3)
    if (ww, wh) != (w, h):
        raise ValueError(f"05_walk_nav.png is {ww}x{wh}, 05_depth16.png is {w}x{h}")
    depth, fails = scene_depth16_to_v2(scene, w, h)
    for f in fails:
        print(f"FAIL: {f}", file=sys.stderr)
    if fails:
        return 1
    out_dir.mkdir(parents=True, exist_ok=True)
    save_png(depth, w, h, 4, out_dir / "depth.png")
    (out_dir / "walk.png").write_bytes((maps / "05_walk_nav.png").read_bytes())
    print(f"Saved depth.png (D = 2R + (B >= 128)) and walk.png ({w}x{h}) -> {out_dir}; build water.png from 06_water_map zones per the water contract")
    return 0


def _cli(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("grid", help="64x36 px coordinate grid over a scene")
    p.add_argument("src")
    p.add_argument("out")
    p.add_argument("--scale", type=int, default=2)
    for name in ("qa-water", "frame"):
        p = sub.add_parser(name)
        p.add_argument("base")
        p.add_argument("water")
        p.add_argument("out")
        if name == "qa-water":
            p.add_argument("--crop", type=int, nargs=4, metavar=("X0", "Y0", "X1", "Y1"))
            p.add_argument("--times", type=float, nargs=4, default=[0.0, 0.5, 1.0, 1.5])
            p.add_argument("--scale", type=int, default=2)
        else:
            p.add_argument("--t", type=float, required=True)
            p.add_argument("--scale", type=int, default=1)
        p.add_argument("--calm-fps", type=float, default=7.0)
        p.add_argument("--fast-fps", type=float, default=9.0)
        p.add_argument("--coast-tangent", type=float, nargs=2, default=[0.8944, -0.4472])
        p.add_argument("--creek-flow", type=float, nargs=2, default=[-0.8944, 0.4472])
        p.add_argument("--rapid-flow", type=float, nargs=2, default=[0.65, 0.76])
    p = sub.add_parser("occlude")
    for a in ("base", "depth", "actor", "out"):
        p.add_argument(a)
    p.add_argument("--at", type=int, nargs=2, required=True, metavar=("X", "Y"))
    p.add_argument("--depth", dest="actor_depth", type=float, required=True)
    p.add_argument("--npc", action="store_true", help="no canopy x-ray (is_player = false)")
    p.add_argument("--scale", type=int, default=1)
    p = sub.add_parser("check-water")
    p.add_argument("water")
    p.add_argument("--size", type=_size, default=(DEFAULT_W, DEFAULT_H))
    p = sub.add_parser("compare")
    p.add_argument("a")
    p.add_argument("b")
    p.add_argument("--min-identical", type=float, default=100.0, help="percent of pixels within tolerance")
    p.add_argument("--tolerance", type=int, default=0, help="max per-channel delta counted as identical")
    p.add_argument("--mask", help="also report pixels where this water map has R >= 16; the gate uses them")
    p.add_argument("--diff-out")
    p = sub.add_parser("encode-walk")
    p.add_argument("walk")
    p.add_argument("out")
    p = sub.add_parser("from-scene", help="convert pixel-scene-craft maps (05_depth16, 05_walk_nav) to depth.png and walk.png")
    p.add_argument("--maps-dir", required=True)
    p.add_argument("--out-dir", required=True)
    p = sub.add_parser("nav-polys")
    p.add_argument("walk")
    p.add_argument("out")
    p.add_argument("--cell", type=int, default=4)
    args = ap.parse_args(argv)
    try:
        return _run(args)
    except (PngError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


def _run(args: argparse.Namespace) -> int:
    if args.cmd == "grid":
        w, h, img = read_image(args.src, 3)
        for y in range(h):
            for x in range(w):
                if x % 64 == 0 or y % 36 == 0:
                    i = (y * w + x) * 3
                    img[i], img[i + 1], img[i + 2] = 255, 230, 80
        save_png(img, w, h, 3, args.out, scale=args.scale)
        print(f"Saved coordinate grid ({w}x{h}, lines every 64x36 px) -> {args.out}")
        return 0
    if args.cmd in ("qa-water", "frame"):
        w, h, (base, wm) = _same_size([args.base, args.water], [3, 3])
        kw = _water_kwargs(args)
        if args.cmd == "frame":
            save_png(render_water_frame(base, wm, args.t, w=w, h=h, **kw), w, h, 3, args.out, scale=args.scale)
            print(f"Saved water frame t={args.t} -> {args.out}")
            return 0
        crop = tuple(args.crop) if args.crop else (0, 0, w, h)
        x0, y0, x1, y1 = crop
        if not (0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h):
            raise ValueError(f"crop {crop} is outside the {w}x{h} scene")
        save_4frame_qa_strip(base, wm, args.out, times=tuple(args.times), crop=crop, w=w, h=h, scale=args.scale, **kw)
        print(f"Saved 2x2 4-frame water QA -> {args.out}")
        return 0
    if args.cmd == "occlude":
        w, h, (base, depth) = _same_size([args.base, args.depth], [3, 4])
        sw, sh, sprite = read_image(args.actor, 4)
        out = composite_actor(base, depth, sprite, sw, sh, args.at[0], args.at[1], args.actor_depth, not args.npc, w=w, h=h)
        save_png(out, w, h, 3, args.out, scale=args.scale)
        print(f"Saved occlusion reference -> {args.out}")
        return 0
    if args.cmd == "check-water":
        w, h, wm = read_image(args.water, 3)
        fails, warns, info = check_water_map(wm, w, h)
        if (w, h) != args.size:
            fails.insert(0, f"size {w}x{h}, contract wants {args.size[0]}x{args.size[1]}")
        print(json.dumps(info))
        for m in warns:
            print(f"WARN: {m}")
        for m in fails:
            print(f"FAIL: {m}")
        if not fails:
            print("PASS: water map matches the channel contract")
        return 1 if fails else 0
    if args.cmd == "compare":
        paths = [args.a, args.b] + ([args.mask] if args.mask else [])
        w, h, bufs = _same_size(paths, [3] * len(paths))
        a, b = bufs[0], bufs[1]
        mask = bufs[2] if args.mask else None
        same = same_m = total_m = max_d = 0
        diff = bytearray(w * h * 3) if args.diff_out else None
        for i in range(w * h):
            d = max(abs(a[i * 3 + k] - b[i * 3 + k]) for k in range(3))
            max_d = max(max_d, d)
            ok = d <= args.tolerance
            same += ok
            if mask is not None and mask[i * 3] >= 16:
                total_m += 1
                same_m += ok
            if diff is not None:
                diff[i * 3 : i * 3 + 3] = bytes(v // 3 for v in a[i * 3 : i * 3 + 3]) if ok else b"\xff\x24\xb4"
        pct = 100.0 * same / (w * h)
        print(f"identical: {pct:.3f}% ({same}/{w * h}) tolerance={args.tolerance} max_delta={max_d}")
        gate = pct
        if mask is not None:
            gate = 100.0 * same_m / total_m if total_m else 0.0
            print(f"identical in mask: {gate:.3f}% ({same_m}/{total_m})")
        if diff is not None:
            save_png(diff, w, h, 3, args.diff_out)
        verdict = gate >= args.min_identical
        print(f"{'PASS' if verdict else 'FAIL'}: {gate:.3f}% {'>=' if verdict else '<'} {args.min_identical}%")
        return 0 if verdict else 1
    if args.cmd == "from-scene":
        return _from_scene(Path(args.maps_dir), Path(args.out_dir))
    if args.cmd == "encode-walk":
        w, h, walk = read_image(args.walk, 3)
        save_png(encode_walk_sdf(walk, w=w, h=h), w, h, 3, args.out)
        print(f"Saved walk SDF -> {args.out}")
        return 0
    w, h, walk = read_image(args.walk, 3)
    loops = extract_walk_polygons(walk, cell=args.cell, w=w, h=h)
    Path(args.out).write_text(json.dumps({"nav_polygons": loops}) + "\n", encoding="utf-8")
    print(f"Saved {len(loops)} nav polygon loops -> {args.out}")
    return 0 if loops else 1


if __name__ == "__main__":
    sys.exit(_cli())
