#!/usr/bin/env python3
# Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, scripts/water_25d_utils.py. Licence notice: NOTICE.md in this skill's folder.
"""Pixel water and 2.5D layer helpers (library; run through scripts/scene_maps.py).

Includes:
- Crash-proof Felzenszwalb O(N) 2D Euclidean Distance Transform (`edt_2d`)
- Walkable Signed Distance Field encoder (`encode_walk_sdf`)
- 16-bit 2.5D Depth + 2x2 Bayer X-Ray encoder (`encode_depth_v2`) + Seat Stipple Clearer
- Bit-identical Dry-Land Protected Water Underbed builder (`build_water_underbed`)
- Animated Water Dry-Bleed forensic checker (`audit_dry_bleed`)
"""

from __future__ import annotations

import sys

try:
    import numpy as np
except ImportError:
    print("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/scene_maps.py ...", file=sys.stderr)
    sys.exit(2)


def _edt_1d(f: np.ndarray) -> np.ndarray:
    n = len(f)
    v = np.zeros(n, dtype=np.int32)
    z = np.zeros(n + 1, dtype=np.float64)
    k = 0
    v[0] = 0
    z[0] = -1e18
    z[1] = 1e18
    for q in range(1, n):
        while True:
            r = v[k]
            s = ((f[q] + q * q) - (f[r] + r * r)) / (2.0 * (q - r))
            if s <= z[k]:
                k -= 1
                if k < 0:
                    k = 0
                    break
            else:
                break
        k += 1
        v[k] = q
        z[k] = s
        z[k + 1] = 1e18
    d = np.zeros(n, dtype=np.float64)
    k = 0
    for q in range(n):
        while z[k + 1] < q:
            k += 1
        r = v[k]
        d[q] = (q - r) * (q - r) + f[r]
    return d


def edt_2d(binary_obstacles: np.ndarray) -> np.ndarray:
    """Exact O(H*W) Euclidean distance to True pixels in binary_obstacles."""
    h, w = binary_obstacles.shape
    inf = 1e12
    f = np.where(binary_obstacles, 0.0, inf)
    g = np.empty_like(f)
    for y in range(h):
        g[y] = _edt_1d(f[y])
    d = np.empty_like(f)
    for x in range(w):
        d[:, x] = _edt_1d(g[:, x])
    return np.sqrt(np.maximum(d, 0.0))


def encode_walk_sdf(walkable: np.ndarray, elev_px: np.ndarray, surface_id: np.ndarray) -> np.ndarray:
    """
    Encode V2.0 Walk Nav PNG:
      R: Signed Distance Field (128 + sdf*2; >=128 walkable, <128 blocked)
      G: Elevation in pixels * 4 (0..63.75px)
      B: Surface material ID (40 wood, 80 sand, 120 stairs, 160 dirt, 200 stone, 240 swash)
    """
    dist_in = edt_2d(~walkable)
    dist_out = edt_2d(walkable)
    sdf = np.where(walkable, dist_in, -dist_out)
    r = np.clip(np.round(128.0 + sdf * 2.0), 0, 255).astype(np.uint8)
    g = np.clip(np.round(elev_px * 4.0), 0, 255).astype(np.uint8)
    b = np.clip(surface_id, 0, 255).astype(np.uint8)
    return np.stack([r, g, b], axis=2)


def encode_depth_v2(
    occluder_mask: np.ndarray,
    depth_d: np.ndarray,
    occluder_tag: np.ndarray,
) -> np.ndarray:
    """
    Encode V2.1 Overflow-Safe 16-bit 2.5D Depth RGBA PNG (supports 640x360, 960x540, 1280x720, 1920x1280+!):
      R: (D >> 8) & 255   (high byte of integer depth D in [0..65535])
      B: D & 255          (low byte -> exact 1px precision: D = R * 256 + B, ZERO 510px cap!)
      G: tag (0=solid wall/rail/prop, 128=overhead canopy 2x2 Bayer X-Ray, 255=ankle foliage)
      A: 255 if occluder else 0 (inactive pixels strictly cleared to RGBA=(0,0,0,0)!)
    """
    d_int = np.clip(np.floor(depth_d), 0, 65535).astype(np.int32)
    r = np.where(occluder_mask, (d_int >> 8) & 255, 0).astype(np.uint8)
    g = np.where(occluder_mask, np.clip(occluder_tag, 0, 255), 0).astype(np.uint8)
    b = np.where(occluder_mask, d_int & 255, 0).astype(np.uint8)
    a = np.where(occluder_mask, 255, 0).astype(np.uint8)
    return np.stack([r, g, b, a], axis=2)


def clear_seat_stipple(depth_rgba: np.ndarray, seat_boxes: list[tuple[int, int, int, int]]) -> np.ndarray:
    """
    Guaranteed 0-Stipple Seated-Actor Law:
    Clears overhanging G==128 canopy Bayer X-Ray tags inside seated sprite bounding boxes
    to full RGBA=(0, 0, 0, 0) so seated characters never flicker behind distant overhead branches.
    """
    out = depth_rgba.copy()
    for x0, y0, x1, y1 in seat_boxes:
        sub = out[y0:y1, x0:x1]
        is_xray = (sub[:, :, 3] > 0) & (sub[:, :, 1] == 128)
        sub[is_xray] = 0
        out[y0:y1, x0:x1] = sub
    return out


def build_water_underbed(
    master_rgb: np.ndarray,
    water_map_rgb: np.ndarray,
    underbed_dark: tuple[int, int, int] = (31, 79, 92),
    underbed_mid: tuple[int, int, int] = (38, 102, 118),
    lum_threshold: float = 165.0,
) -> tuple[np.ndarray, int]:
    """
    Clean ONLY frozen bright white waterfall/surf pixels strictly inside water_map.R > 0
    into a 2x2 Bayer-dithered dark-jade underbed. Guarantees 0 dry-land pixels touched!
    """
    out = master_rgb.copy()
    wmask = water_map_rgb[:, :, 0] > 0
    lum = (
        0.299 * master_rgb[:, :, 0]
        + 0.587 * master_rgb[:, :, 1]
        + 0.114 * master_rgb[:, :, 2]
    )
    to_clean = wmask & (lum >= lum_threshold)
    h, w = to_clean.shape
    yy, xx = np.meshgrid(np.arange(h), np.arange(w), indexing="ij")
    checker = ((xx + yy) & 1) == 0
    c_dark = np.array(underbed_dark, dtype=np.uint8)
    c_mid = np.array(underbed_mid, dtype=np.uint8)
    out[to_clean & checker] = c_dark
    out[to_clean & (~checker)] = c_mid
    # Verify 0 dry pixels modified
    dry_diff = int(np.sum(np.any(out[~wmask] != master_rgb[~wmask], axis=1)))
    if dry_diff != 0:
        raise RuntimeError(f"dry-land integrity violation: {dry_diff} px modified")
    return out, int(to_clean.sum())


def audit_dry_bleed(rendered_frame: np.ndarray, base_frame: np.ndarray, water_map_rgb: np.ndarray) -> int:
    """Return exact count of dry pixels (water_map.R == 0) modified by animated water rendering."""
    dry = water_map_rgb[:, :, 0] == 0
    changed = np.any(rendered_frame != base_frame, axis=2)
    return int(np.sum(dry & changed))
