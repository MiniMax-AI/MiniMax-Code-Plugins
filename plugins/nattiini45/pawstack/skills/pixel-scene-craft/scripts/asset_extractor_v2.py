#!/usr/bin/env python3
# Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, scripts/asset_extractor_v2.py. Licence notice: NOTICE.md in this skill's folder.
"""Virtual-grid sprite and tile extractor with binary-alpha and seamless-tile audits.

Features:
- 24x24 fine sub-pixel phase search + 3x3 core median sampling (zero blur, zero doubled outlines)
- Strict {0, 255} binary alpha chroma-key extraction (#38c878 green or #FF00FF magenta)
- Automated enclosed chroma-pocket sweep (catches trapped green in wheel spokes, trellises, vents)
- Seamless 64x64 3x3 wraparound tile validator
- Full-directory forensic cleanliness audit (non-binary alpha, chroma fringe, pure #000000 black)

Usage:
  python3 scripts/asset_extractor_v2.py extract-sheet --raw <sheet.png> --grid 320x180 --cols 4 --rows 2 --names a,b,... --out-dir <dir>
  python3 scripts/asset_extractor_v2.py audit-dir --dir <sprites>
  python3 scripts/asset_extractor_v2.py verify-tiles --dir <tiles>
Exit 0 = all pass, 1 = a sprite or tile fails, 2 = usage error.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import deque
from pathlib import Path
from typing import Dict, List, Tuple

try:
    import numpy as np
    from PIL import Image
except ImportError:
    print("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/asset_extractor_v2.py ...", file=sys.stderr)
    sys.exit(2)


def extract_virtual_grid(raw_rgb: np.ndarray, grid_w: int, grid_h: int) -> Tuple[np.ndarray, float]:
    """24x24 fine sub-pixel phase search + 3x3 core median sampling."""
    H, W = raw_rgb.shape[:2]
    sx = W / float(grid_w)
    sy = H / float(grid_h)

    # Search sub-pixel phase minimizing within-cell RGB MAD across sampled cells
    xs_idx = np.linspace(4, grid_w - 5, min(60, grid_w - 8)).astype(int)
    ys_idx = np.linspace(4, grid_h - 5, min(40, grid_h - 8)).astype(int)

    best_phase = (0.5, 0.5)
    best_mad = 1e9
    for py in np.linspace(0.25, 0.75, 11):
        for px in np.linspace(0.25, 0.75, 11):
            cx = np.clip(np.round((xs_idx + px) * sx).astype(int), 1, W - 2)
            cy = np.clip(np.round((ys_idx + py) * sy).astype(int), 1, H - 2)
            gy, gx = np.meshgrid(cy, cx, indexing="ij")
            center = raw_rgb[gy, gx].astype(np.float32)
            mad = (
                np.mean(np.abs(raw_rgb[gy, gx - 1].astype(np.float32) - center))
                + np.mean(np.abs(raw_rgb[gy, gx + 1].astype(np.float32) - center))
                + np.mean(np.abs(raw_rgb[gy - 1, gx].astype(np.float32) - center))
                + np.mean(np.abs(raw_rgb[gy + 1, gx].astype(np.float32) - center))
            ) / 4.0
            if mad < best_mad:
                best_mad = float(mad)
                best_phase = (float(px), float(py))

    px, py = best_phase
    cx = np.clip(np.round((np.arange(grid_w) + px) * sx).astype(int), 1, W - 2)
    cy = np.clip(np.round((np.arange(grid_h) + py) * sy).astype(int), 1, H - 2)
    gy, gx = np.meshgrid(cy, cx, indexing="ij")

    # 3x3 core median around each virtual pixel center
    stack = np.stack(
        [raw_rgb[gy + dy, gx + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)],
        axis=0,
    )
    out = np.median(stack, axis=0).astype(np.uint8)
    return out, best_mad


def is_chroma_mask(rgb: np.ndarray, key: str = "green", thresh: float = 46.0) -> np.ndarray:
    r = rgb[:, :, 0].astype(np.float32)
    g = rgb[:, :, 1].astype(np.float32)
    b = rgb[:, :, 2].astype(np.float32)
    if key == "magenta":
        target = np.array([255.0, 0.0, 255.0], dtype=np.float32)
        dist = np.sqrt((r - target[0]) ** 2 + (g - target[1]) ** 2 + (b - target[2]) ** 2)
        return (dist < thresh * 1.4) | ((r > 195) & (b > 195) & (g < 85))
    # Default #38c878 studio chroma green
    target = np.array([56.0, 200.0, 120.0], dtype=np.float32)
    dist = np.sqrt((r - target[0]) ** 2 + (g - target[1]) ** 2 + (b - target[2]) ** 2)
    return (dist < thresh) | ((g > 165) & (g - r > 70) & (g - b > 35))


def extract_binary_sprite(
    cell_rgb: np.ndarray,
    key: str = "green",
    thresh: float = 46.0,
    clean_enclosed: bool = True,
) -> np.ndarray:
    """Extract strict {0, 255} binary-alpha RGBA sprite with 0 chroma fringe & 0 pure black."""
    h, w = cell_rgb.shape[:2]
    chroma = is_chroma_mask(cell_rgb, key=key, thresh=thresh)

    # Outer flood-fill from cell perimeter
    bg = np.zeros((h, w), dtype=bool)
    q: deque[Tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if chroma[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if chroma[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and chroma[ny, nx] and not bg[ny, nx]:
                bg[ny, nx] = True
                q.append((nx, ny))

    # Enclosed chroma-pocket sweep (spokes, lattices, open vents, branch windows)
    if clean_enclosed:
        strict_chroma = is_chroma_mask(cell_rgb, key=key, thresh=thresh * 0.72)
        bg |= strict_chroma

    # 1px fringe despill strictly along newly exposed outer border
    fg = ~bg
    dil_bg = np.zeros_like(bg)
    dil_bg[1:, :] |= bg[:-1, :]
    dil_bg[:-1, :] |= bg[1:, :]
    dil_bg[:, 1:] |= bg[:, :-1]
    dil_bg[:, :-1] |= bg[:, 1:]
    border_fringe = fg & dil_bg & is_chroma_mask(cell_rgb, key=key, thresh=thresh * 1.35)
    fg &= ~border_fringe

    # Lift any accidental pure #000000 to warm deep espresso #1e1418
    out_rgb = cell_rgb.copy()
    pb = fg & (out_rgb[:, :, 0] == 0) & (out_rgb[:, :, 1] == 0) & (out_rgb[:, :, 2] == 0)
    out_rgb[pb] = (30, 20, 24)

    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[:, :, :3] = out_rgb
    rgba[:, :, 3] = fg.astype(np.uint8) * 255
    rgba[~fg, :3] = 0

    ys, xs = np.where(fg)
    if len(xs) == 0:
        return rgba
    return rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]


def audit_png(path: Path, key: str = "green") -> Dict:
    im = Image.open(path)
    arr = np.array(im.convert("RGBA"))
    a = arr[:, :, 3]
    fg = a > 0
    non_binary = int(np.sum((a > 0) & (a < 255)))
    pure_black = int(np.sum(fg & (arr[:, :, 0] == 0) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 0)))

    rgb = arr[:, :, :3].astype(np.float32)
    target = np.array([255.0, 0.0, 255.0] if key == "magenta" else [56.0, 200.0, 120.0], dtype=np.float32)
    dist = np.sqrt(np.sum((rgb - target) ** 2, axis=2))

    # 1) Outer border fringe: opaque pixels adjacent to transparent background within dist < 38 of chroma key
    bg = ~fg
    adj_bg = np.zeros_like(bg)
    adj_bg[1:, :] |= bg[:-1, :]
    adj_bg[:-1, :] |= bg[1:, :]
    adj_bg[:, 1:] |= bg[:, :-1]
    adj_bg[:, :-1] |= bg[:, 1:]
    border_fringe = int(np.sum(fg & adj_bg & (dist < 38.0)))

    # 2) Trapped interior chroma pockets: opaque pixels strictly matching chroma key (dist < 24)
    trapped_chroma = int(np.sum(fg & (dist < 24.0)))
    return {
        "file": path.name,
        "size": [int(im.width), int(im.height)],
        "opaque_px": int(fg.sum()),
        "non_binary_alpha": non_binary,
        "pure_black_px": pure_black,
        "chroma_fringe_px": border_fringe,
        "trapped_chroma_px": trapped_chroma,
        "pass": (non_binary == 0 and pure_black == 0 and border_fringe == 0 and trapped_chroma == 0),
    }


def verify_tile_seamless(path: Path, size: int = 64) -> Dict:
    arr = np.array(Image.open(path).convert("RGB"), dtype=np.float32)
    h, w = arr.shape[:2]
    h_wrap = float(np.mean(np.abs(arr[:, 0, :] - arr[:, -1, :])))
    v_wrap = float(np.mean(np.abs(arr[0, :, :] - arr[-1, :, :])))
    h_int = float(np.mean(np.abs(arr[:, 1:, :] - arr[:, :-1, :])))
    v_int = float(np.mean(np.abs(arr[1:, :, :] - arr[:-1, :, :])))
    h_ratio = h_wrap / max(h_int, 1.0)
    v_ratio = v_wrap / max(v_int, 1.0)
    pb = int(np.sum((arr[:, :, 0] == 0) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 0)))
    ok = ((h_ratio <= 2.2 or h_wrap <= 5.5) and (v_ratio <= 2.2 or v_wrap <= 5.5) and pb == 0 and (w, h) == (size, size))
    return {
        "file": path.name,
        "size": [w, h],
        "h_wrap_mae": round(h_wrap, 2),
        "v_wrap_mae": round(v_wrap, 2),
        "h_wrap_ratio": round(h_ratio, 3),
        "v_wrap_ratio": round(v_ratio, 3),
        "pure_black_px": pb,
        "pass": ok,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Virtual-grid asset extractor and auditor")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_ex = sub.add_parser("extract-sheet", help="Snap a raw 16:9 generated sheet to virtual grid and slice slots")
    p_ex.add_argument("--raw", required=True)
    p_ex.add_argument("--grid", default="320x180", help="Virtual grid WxH (e.g. 448x252 for trees, 320x180 for props)")
    p_ex.add_argument("--cols", type=int, required=True)
    p_ex.add_argument("--rows", type=int, required=True)
    p_ex.add_argument("--names", required=True, help="Comma-separated sprite IDs (row-major)")
    p_ex.add_argument("--key", choices=["green", "magenta"], default="green")
    p_ex.add_argument("--out-dir", required=True)

    p_au = sub.add_parser("audit-dir", help="Forensic cleanliness audit of all PNGs in a directory")
    p_au.add_argument("--dir", required=True)
    p_au.add_argument("--key", choices=["green", "magenta"], default="green")

    p_tl = sub.add_parser("verify-tiles", help="Verify 3x3 wraparound seamlessness of ground/floor tiles")
    p_tl.add_argument("--dir", required=True)
    p_tl.add_argument("--tile-size", type=int, default=64)

    args = ap.parse_args()
    if args.cmd == "extract-sheet":
        try:
            gw, gh = [int(v) for v in args.grid.lower().split("x")]
        except ValueError:
            ap.error(f"--grid must be WxH, got {args.grid!r}")
        raw = np.array(Image.open(args.raw).convert("RGB"))
        snapped, mad = extract_virtual_grid(raw, gw, gh)
        out_dir = Path(args.out_dir).resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        Image.fromarray(snapped, "RGB").save(out_dir / "_snapped_1x.png")  # "_" files are skipped by the audits
        names = [n.strip() for n in args.names.split(",") if n.strip()]
        cw, ch = gw // args.cols, gh // args.rows
        results = []
        for idx, name in enumerate(names):
            r, c = divmod(idx, args.cols)
            cell = snapped[r * ch : (r + 1) * ch, c * cw : (c + 1) * cw]
            rgba = extract_binary_sprite(cell, key=args.key)
            p = out_dir / f"{name}.png"
            Image.fromarray(rgba, "RGBA").save(p)
            results.append(audit_png(p, key=args.key))
        print(json.dumps({"grid": [gw, gh], "phase_mad": round(mad, 3), "sprites": results}, indent=2))
        if any(not r["pass"] for r in results):
            sys.exit(1)
    elif args.cmd == "audit-dir":
        d = Path(args.dir).resolve()
        if not d.is_dir():
            ap.error(f"{d} is not a directory")
        rows = [audit_png(p, key=args.key) for p in sorted(d.glob("*.png")) if not p.name.startswith("_")]
        fails = [r for r in rows if not r["pass"]]
        print(json.dumps({"total": len(rows), "passed": len(rows) - len(fails), "failed": fails}, indent=2))
        if fails or not rows:
            sys.exit(1)
    elif args.cmd == "verify-tiles":
        d = Path(args.dir).resolve()
        if not d.is_dir():
            ap.error(f"{d} is not a directory")
        rows = [verify_tile_seamless(p, args.tile_size) for p in sorted(d.glob("*.png")) if not p.name.startswith("_")]
        fails = [r for r in rows if not r["pass"]]
        print(json.dumps({"total": len(rows), "passed": len(rows) - len(fails), "tiles": rows}, indent=2))
        if fails or not rows:
            sys.exit(1)


if __name__ == "__main__":
    main()
