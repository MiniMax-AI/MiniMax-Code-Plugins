#!/usr/bin/env python3
# Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, scripts/qa_scene_audit.py. Licence notice: NOTICE.md in this skill's folder.
"""
Release gate for isometric pixel scenes and asset packs.

Checks:
1. Master SHA-256 Read-Only integrity (optional --sha-json)
2. Pure #000000 black pixel count == 0
3. Localized straight-line tile seam scan
4. Optional BaseClean WaterUnderbed dry-land bit-for-bit identity (dry_diff == 0)
5. Optional Sprite/Layer directory check: strict {0, 255} binary alpha, 0 chroma fringe, 0 pure black
6. Optional seamless ground-tile directory check

Exit 0 = pass, 1 = a check failed, 2 = usage or input error.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

try:
    import numpy as np
    from PIL import Image
except ImportError:
    print("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/qa_scene_audit.py ...", file=sys.stderr)
    sys.exit(2)

from asset_extractor_v2 import audit_png, verify_tile_seamless
from domino_v52 import scan_straight_line_seams, sha256_file


def main() -> None:
    ap = argparse.ArgumentParser(description="Isometric pixel scene release gate")
    ap.add_argument("--master", default=None, help="Scene master PNG to audit")
    ap.add_argument("--sha-json", default=None, help="Expected master_sha256.json lockfile")
    ap.add_argument("--underbed", default=None, help="Water underbed PNG to verify 0 dry diff")
    ap.add_argument("--water-map", default=None, help="06_water_map.png paired with --underbed")
    ap.add_argument("--sprites-dir", default=None, help="Directory of binary-alpha sprite PNGs")
    ap.add_argument("--tiles-dir", default=None, help="Directory of seamless 64x64 tile PNGs")
    ap.add_argument("--tile-size", type=int, default=64)
    ap.add_argument("--seam-threshold", type=float, default=1.75)
    args = ap.parse_args()

    if not (args.master or args.sprites_dir or args.tiles_dir):
        ap.error("give at least one of --master, --sprites-dir, --tiles-dir")
    if args.sha_json and not args.master:
        ap.error("--sha-json needs --master")
    if bool(args.underbed) != bool(args.water_map):
        ap.error("--underbed and --water-map go together")
    for path in (args.master, args.sha_json, args.underbed, args.water_map):
        if path and not Path(path).is_file():
            ap.error(f"{path} not found")
    report = {"pass": True, "checks": {}}

    if args.master:
        mp = Path(args.master).resolve()
        arr = np.array(Image.open(mp).convert("RGB"))
        pb = int(np.sum((arr[:, :, 0] == 0) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 0)))
        digest = sha256_file(mp)
        sha_ok = True
        if args.sha_json:
            exp = json.loads(Path(args.sha_json).read_text(encoding="utf-8")).get("sha256")
            sha_ok = (digest == exp)
        seams = scan_straight_line_seams(mp, segment_len=32, threshold=args.seam_threshold)
        master_ok = (pb == 0) and sha_ok and (len(seams["global_rows_gt_threshold"]) == 0)
        report["checks"]["master"] = {
            "file": mp.name,
            "size": [int(arr.shape[1]), int(arr.shape[0])],
            "sha256": digest,
            "sha_match": sha_ok,
            "pure_black_px": pb,
            "global_seam_rows": seams["global_rows_gt_threshold"],
            "pass": master_ok,
        }
        if not master_ok:
            report["pass"] = False

        if args.underbed and args.water_map:
            ub = np.array(Image.open(args.underbed).convert("RGB"))
            wm = np.array(Image.open(args.water_map).convert("RGB"))
            dry = wm[:, :, 0] == 0
            dry_diff = int(np.sum(np.any(ub[dry] != arr[dry], axis=1)))
            report["checks"]["underbed"] = {"dry_diff_px": dry_diff, "pass": dry_diff == 0}
            if dry_diff != 0:
                report["pass"] = False

    if args.sprites_dir:
        d = Path(args.sprites_dir).resolve()
        rows = [audit_png(p, key="green") for p in sorted(d.glob("*.png")) if not p.name.startswith("_")]
        fails = [r for r in rows if not r["pass"]]
        report["checks"]["sprites"] = {
            "total": len(rows),
            "passed": len(rows) - len(fails),
            "failed": fails,
            "pass": bool(rows) and not fails,
        }
        if fails or not rows:
            report["pass"] = False

    if args.tiles_dir:
        d = Path(args.tiles_dir).resolve()
        rows = [verify_tile_seamless(p, args.tile_size) for p in sorted(d.glob("*.png")) if not p.name.startswith("_")]
        fails = [r for r in rows if not r["pass"]]
        report["checks"]["tiles"] = {
            "total": len(rows),
            "passed": len(rows) - len(fails),
            "failed": fails,
            "pass": bool(rows) and not fails,
        }
        if fails or not rows:
            report["pass"] = False

    print(json.dumps(report, indent=2))
    if not report["pass"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
