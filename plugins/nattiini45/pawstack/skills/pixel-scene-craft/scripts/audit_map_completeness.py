#!/usr/bin/env python3
# Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, scripts/audit_map_completeness.py. Licence notice: NOTICE.md in this skill's folder.
"""
Post-assembly full-map seam, chromatic-drift and 3D completeness audit.

Run AFTER every full map assembly or partial tile edit BEFORE declaring a scene done:
  1. Pure-Black & Pixel-Integrity Check (`pure_black == 0`).
  2. Global Ground Chromatic Uniformity Check (Anti-Domino Warm/Amber Drift):
     Uses `05_walk_nav.png` (B == 200 stone) & `05_depth16.png` (D = R*256+B == 0)
     plus sunlit 3D stone luminance to verify every tile's sunlit stone pavers
     stay cool-neutral (`R - B <= max_rb`) with low cross-tile variance (`delta_rb <= max_delta_rb`).
  3. Full-Canvas Seam Scan (`domino_v52.py scan-seams` logic):
     Verifies zero global horizontal seam rows and exports a 200% zoom hotspot sheet.
  4. 3D-vs-Master Structural Completeness Check (Missing-Prop & Ghost-Remnant Detector):
     Detects foreground 3D structures (`D > 0` in `05_depth16.png`) that differ sharply
     from the assembled master or unexpected dark/colored remnants left over on flat
     `D == 0` open ground (e.g., a missing newly added signpost or a half-cut deleted bench!).

Usage:
  python3 scripts/audit_map_completeness.py --master <Master.png> --maps-dir <maps> \
    --out-dir <audit_report> --max-rb 18.0 --max-delta-rb 15.0

Exit 0 = overall_pass, 1 = a check failed, 2 = usage or input error.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

try:
    import numpy as np
    from PIL import Image, ImageDraw
    from scipy.ndimage import binary_dilation, label
except ImportError:
    print("ERROR: needs numpy, Pillow and scipy: uv run --with numpy --with pillow --with scipy python3 scripts/audit_map_completeness.py ...", file=sys.stderr)
    sys.exit(2)


def _load_rgb(path: Path) -> np.ndarray:
    return np.array(Image.open(path).convert("RGB"))


def check_ground_chromatic_drift(
    master: np.ndarray,
    col3d: np.ndarray | None,
    nav: np.ndarray | None,
    dep: np.ndarray | None,
    max_rb: float,
    max_delta_rb: float,
) -> dict:
    h, w = master.shape[:2]
    if col3d is None or nav is None or dep is None:
        return {"skipped": True, "reason": "maps-dir missing 01_color/05_walk_nav/05_depth16"}

    D = dep[:, :, 0].astype(np.int32) * 256 + dep[:, :, 2].astype(np.int32)
    sat3d = col3d.max(axis=2).astype(np.int32) - col3d.min(axis=2).astype(np.int32)
    lum3d = col3d.mean(axis=2)
    # Sunlit architectural stone pavers from 3D ground mask (excluding props & deep shadows)
    near_prop = binary_dilation(D > 0, iterations=2)
    sunlit_stone = (nav[:, :, 2] == 200) & (D == 0) & (~near_prop) & (sat3d <= 34) & (lum3d >= 158)

    if sunlit_stone.sum() < 200:
        return {"skipped": True, "reason": f"too few sunlit stone pixels ({int(sunlit_stone.sum())})"}

    # Divide canvas into a 4x3 regional grid to catch domino tile-by-tile drift
    rb = master[:, :, 0].astype(np.float32) - master[:, :, 2].astype(np.float32)
    regions = []
    gy, gx = 3, 4
    for r in range(gy):
        y0, y1 = r * h // gy, (r + 1) * h // gy
        for c in range(gx):
            x0, x1 = c * w // gx, (c + 1) * w // gx
            m = sunlit_stone[y0:y1, x0:x1]
            cnt = int(m.sum())
            if cnt < 150:
                continue
            vals = rb[y0:y1, x0:x1][m]
            mean_rb = float(vals.mean())
            rgb_mean = [round(float(master[y0:y1, x0:x1, ch][m].mean()), 1) for ch in range(3)]
            regions.append({
                "cell": f"R{r}C{c}",
                "box": [x0, y0, x1, y1],
                "px": cnt,
                "mean_rgb": rgb_mean,
                "mean_rb": round(mean_rb, 2),
                "flagged": mean_rb > max_rb,
            })

    if not regions:
        return {"skipped": True, "reason": "no region with >= 150 sunlit stone pixels"}

    rbs = [reg["mean_rb"] for reg in regions]
    delta_rb = round(max(rbs) - min(rbs), 2)
    max_obs = round(max(rbs), 2)
    passed = (max_obs <= max_rb) and (delta_rb <= max_delta_rb)
    return {
        "pass": passed,
        "global_mean_rb": round(float(rb[sunlit_stone].mean()), 2),
        "min_region_rb": round(min(rbs), 2),
        "max_region_rb": max_obs,
        "delta_rb": delta_rb,
        "thresholds": {"max_rb": max_rb, "max_delta_rb": max_delta_rb},
        "regions": regions,
    }


def check_global_seams(master: np.ndarray, threshold: float = 1.5) -> dict:
    arr = master.astype(np.float32)
    row_diffs = np.mean(np.abs(arr[1:, :, :] - arr[:-1, :, :]), axis=(1, 2))
    col_diffs = np.mean(np.abs(arr[:, 1:, :] - arr[:, :-1, :]), axis=(0, 2))

    # Compare each boundary line against its 6-pixel local neighbor baseline
    def _scan_1d(diffs: np.ndarray, axis_name: str) -> list[dict]:
        hits = []
        n = len(diffs)
        for i in range(6, n - 6):
            neigh = np.concatenate([diffs[i - 6 : i - 1], diffs[i + 2 : i + 7]])
            base = float(np.median(neigh)) + 1e-4
            ratio = float(diffs[i] / base)
            if ratio > threshold and diffs[i] > 6.0:
                hits.append({axis_name: i + 1, "grad": round(float(diffs[i]), 2), "ratio": round(ratio, 3)})
        return hits

    h_hits = _scan_1d(row_diffs, "y")
    v_hits = _scan_1d(col_diffs, "x")
    return {
        "pass": len(h_hits) == 0,
        "global_horizontal_seams": h_hits,
        "global_vertical_spikes_count": len(v_hits),
        "top_vertical_spikes": sorted(v_hits, key=lambda d: -d["ratio"])[:10],
    }


def check_3d_completeness(
    master: np.ndarray,
    col3d: np.ndarray | None,
    nav: np.ndarray | None,
    dep: np.ndarray | None,
    wmap: np.ndarray | None,
    out_dir: Path,
) -> dict:
    """
    Detect obvious missing props (3D foreground D > 0 where Master looks like flat ground)
    OR ghost remnants of deleted props (3D open ground D == 0 where Master has saturated/dark
    unexplained prop blobs far from any D > 0 structure or water edge).
    """
    if col3d is None or nav is None or dep is None:
        return {"skipped": True, "reason": "maps-dir missing 01_color/05_walk_nav/05_depth16"}

    D = dep[:, :, 0].astype(np.int32) * 256 + dep[:, :, 2].astype(np.int32)
    sat3d = col3d.max(axis=2).astype(np.int32) - col3d.min(axis=2).astype(np.int32)
    # 1. Ghost-remnant detector on flat open stone ground (away from D > 0 props & water edges)
    far_from_props = ~binary_dilation(D > 0, iterations=6)
    if wmap is not None:
        far_from_props &= ~binary_dilation(wmap[:, :, 0] > 0, iterations=10)
    # Exclude steep quay/stair steps (nav[:,:,2] == 120) within 8px
    far_from_props &= ~binary_dilation(nav[:, :, 2] == 120, iterations=8)
    open_stone_3d = (nav[:, :, 2] == 200) & (D == 0) & far_from_props & (sat3d <= 32)
    m_sat = master.max(axis=2).astype(np.int32) - master.min(axis=2).astype(np.int32)
    m_lum = master.mean(axis=2)
    # Unexpected dark/vivid prop pixels sitting in the middle of empty 3D open ground
    ghost_px = open_stone_3d & ((m_lum < 72) | (m_sat > 68))
    lbl_g, n_g = label(ghost_px)
    ghost_blobs = []
    for cid in range(1, n_g + 1):
        ys, xs = np.where(lbl_g == cid)
        if len(xs) >= 18:
            ghost_blobs.append({
                "px": int(len(xs)),
                "bbox": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())],
            })

    # 2. Missing-prop detector: 3D standalone thin/small foreground props (D > 0) whose pixels in
    #    Master have nearly identical flat neutral color to surrounding D == 0 ground!
    #    Flag connected D > 0 blobs with low Master contrast vs surrounding open ground.
    master_f = master.astype(np.float32)
    col3d_f = col3d.astype(np.float32)
    grad_m = np.zeros(master.shape[:2], dtype=np.float32)
    grad_m[:-1, :] += np.mean(np.abs(master_f[1:, :, :] - master_f[:-1, :, :]), axis=2)
    grad_m[:, :-1] += np.mean(np.abs(master_f[:, 1:, :] - master_f[:, :-1, :]), axis=2)
    grad_m *= 0.5

    lbl_p, n_p = label(D > 0)
    missing_blobs = []
    for cid in range(1, n_p + 1):
        prop_mask = lbl_p == cid
        px_cnt = int(prop_mask.sum())
        if px_cnt < 16 or px_cnt > 1800:
            continue
        ring = binary_dilation(prop_mask, iterations=5) & (~binary_dilation(D > 0, iterations=1)) & (D == 0)
        if int(ring.sum()) < 24:
            continue
        # Only audit props that visibly stand out from surrounding ground in the 3D greybox
        ring_3d_rgb = col3d_f[ring].mean(axis=0)
        prop_3d_diff = float(np.mean(np.abs(col3d_f[prop_mask] - ring_3d_rgb)))
        if prop_3d_diff < 14.0:
            continue
        ring_m_rgb = master_f[ring].mean(axis=0)
        prop_m_diff = float(np.mean(np.abs(master_f[prop_mask] - ring_m_rgb)))
        prop_m_grad = float(grad_m[prop_mask].mean())
        if prop_m_diff < 14.0 and prop_m_grad < 12.0:
            ys, xs = np.where(prop_mask)
            missing_blobs.append({
                "px": px_cnt,
                "bbox": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())],
                "master_vs_ground_mae": round(prop_m_diff, 2),
                "master_interior_grad": round(prop_m_grad, 2),
            })

    vis = master.copy()
    im_vis = Image.fromarray(vis)
    draw = ImageDraw.Draw(im_vis)
    for b in ghost_blobs:
        x0, y0, x1, y1 = b["bbox"]
        draw.rectangle([max(0, x0 - 4), max(0, y0 - 4), x1 + 4, y1 + 4], outline=(255, 60, 60), width=2)
        draw.text((max(0, x0 - 4), max(0, y0 - 14)), f"GHOST({b['px']}px)", fill=(255, 90, 90))
    for b in missing_blobs:
        x0, y0, x1, y1 = b["bbox"]
        draw.rectangle([max(0, x0 - 4), max(0, y0 - 4), x1 + 4, y1 + 4], outline=(255, 195, 40), width=2)
        draw.text((max(0, x0 - 4), max(0, y0 - 14)), f"MISSING({b['px']}px)", fill=(255, 215, 70))

    overlay_path = out_dir / "audit_3d_completeness_overlay.png"
    im_vis.save(overlay_path)

    return {
        "pass": (len(ghost_blobs) == 0) and (len(missing_blobs) == 0),
        "ghost_remnant_blobs": ghost_blobs,
        "missing_prop_blobs": missing_blobs,
        "overlay_png": str(overlay_path),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="Full-map seam, chromatic-drift and 3D completeness audit")
    ap.add_argument("--master", required=True, help="Assembled logical pixel-art master PNG")
    ap.add_argument("--maps-dir", default="", help="Optional 3D maps dir containing 01_color.png, 05_walk_nav.png, 05_depth16.png")
    ap.add_argument("--out-dir", required=True, help="Output directory for JSON report and visual overlays")
    ap.add_argument("--max-rb", type=float, default=18.0, help="Max allowed sunlit stone R-B (default: 18.0 for cool-grey albedo)")
    ap.add_argument("--max-delta-rb", type=float, default=15.0, help="Max allowed cross-region R-B drift (default: 15.0)")
    ap.add_argument("--seam-threshold", type=float, default=1.5, help="Global seam gradient ratio threshold")
    args = ap.parse_args()

    master_path = Path(args.master).resolve()
    if not master_path.is_file():
        print(f"ERROR: {master_path} not found", file=sys.stderr)
        return 2
    if args.maps_dir and not Path(args.maps_dir).is_dir():
        print(f"ERROR: maps dir {args.maps_dir} not found", file=sys.stderr)
        return 2
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    master = _load_rgb(master_path)
    pure_black = int(((master[:, :, 0] == 0) & (master[:, :, 1] == 0) & (master[:, :, 2] == 0)).sum())

    col3d = nav = dep = wmap = None
    if args.maps_dir:
        mdir = Path(args.maps_dir).resolve()
        if (mdir / "01_color.png").exists():
            col3d = _load_rgb(mdir / "01_color.png")
        if (mdir / "05_walk_nav.png").exists():
            nav = _load_rgb(mdir / "05_walk_nav.png")
        if (mdir / "05_depth16.png").exists():
            dep = _load_rgb(mdir / "05_depth16.png")
        if (mdir / "06_water_map.png").exists():
            wmap = _load_rgb(mdir / "06_water_map.png")

    chroma = check_ground_chromatic_drift(master, col3d, nav, dep, args.max_rb, args.max_delta_rb)
    seams = check_global_seams(master, args.seam_threshold)
    comp = check_3d_completeness(master, col3d, nav, dep, wmap, out_dir)

    overall_pass = (
        pure_black == 0
        and seams.get("pass", True)
        and chroma.get("pass", True)
        and comp.get("pass", True)
    )
    report = {
        "master": str(master_path),
        "size": [int(master.shape[1]), int(master.shape[0])],
        "overall_pass": overall_pass,
        "pure_black_px": pure_black,
        "ground_chromatic_drift": chroma,
        "global_seams": seams,
        "completeness_3d": comp,
    }
    report_path = out_dir / "audit_map_completeness.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0 if overall_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
