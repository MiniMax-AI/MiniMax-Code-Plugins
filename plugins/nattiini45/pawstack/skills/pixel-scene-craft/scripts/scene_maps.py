#!/usr/bin/env python3
"""Engine-neutral 2:1 camera math and greybox map contract for pixel scenes.

  python3 scripts/scene_maps.py camera --width 640 --height 360 --ppm 32 [--elevation 30]
  python3 scripts/scene_maps.py encode-walk --raw <walk_raw.png> --out <05_walk_nav.png>
  python3 scripts/scene_maps.py check-maps --maps-dir <maps>
  python3 scripts/scene_maps.py underbed --master <Master.png> --water-map <06_water_map.png> --out <underbed.png>
  python3 scripts/scene_maps.py contact-sheet --image <01_color.png> --out <sheet.png> [--scale 2] [--mark-x 192]

Exit 0 = pass, 1 = a check failed, 2 = usage or input error. camera is stdlib only;
the rest needs numpy and Pillow.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

MAP_FILES = ("01_color.png", "02_hard_mask.png", "05_walk_nav.png", "05_depth16.png", "06_water_map.png")
SURFACE_IDS = {0, 40, 80, 120, 160, 200, 240}
DEPTH_TAGS = {0, 128, 255}


def need_numpy():
    try:
        import numpy as np
        from PIL import Image
    except ImportError:
        print("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/scene_maps.py ...", file=sys.stderr)
        sys.exit(2)
    return np, Image


def camera_numbers(width: int, height: int, ppm: float, azimuth: float, elevation: float) -> dict:
    az, el = math.radians(azimuth), math.radians(elevation)
    # View direction from target to camera; screen right and up vectors of an orthographic camera.
    fwd = (math.cos(el) * math.sin(az), math.sin(el), math.cos(el) * math.cos(az))
    right = (math.cos(az), 0.0, -math.sin(az))
    up = (-math.sin(el) * math.sin(az), math.cos(el), -math.sin(el) * math.cos(az))

    def project(p):
        return (sum(a * b for a, b in zip(p, right)) * ppm, -sum(a * b for a, b in zip(p, up)) * ppm)

    ex, ez = project((1, 0, 0)), project((0, 0, 1))
    ratio_x = abs(ex[0]) / max(1e-12, abs(ex[1]))
    ratio_z = abs(ez[0]) / max(1e-12, abs(ez[1]))
    err = max(abs(abs(ex[0]) - 2 * abs(ex[1])), abs(abs(ez[0]) - 2 * abs(ez[1])))
    d = 60.0
    return {
        "azimuth_deg": azimuth,
        "elevation_deg": elevation,
        "ortho_px_per_m": ppm,
        "logical_size": [width, height],
        "ortho_half_extent_m": [width / 2 / ppm, height / 2 / ppm],
        "unity_orthographic_size_m": height / 2 / ppm,
        "godot_camera3d_size_m_keep_height": height / ppm,
        "unreal_ortho_width_cm": width / ppm * 100.0,
        "threejs_frustum_lrtb_m": [-width / 2 / ppm, width / 2 / ppm, height / 2 / ppm, -height / 2 / ppm],
        "camera_position_for_distance_60": [round(d * fwd[0], 6), round(d * fwd[1], 6), round(d * fwd[2], 6)],
        "pitch_deg": -elevation,
        "yaw_deg": azimuth,
        "world_x_axis_px": [round(ex[0], 6), round(ex[1], 6)],
        "world_z_axis_px": [round(ez[0], 6), round(ez[1], 6)],
        "world_up_1m_px": round(math.cos(el) * ppm, 6),
        "iso_2to1_ratio_x": round(ratio_x, 6),
        "iso_2to1_ratio_z": round(ratio_z, 6),
        "ortho_axis_error_px": round(err, 9),
        "char_sprite_height_px_1_78m": round(1.78 * ppm, 1),
        "vertical_1_78m_in_render_px": round(1.78 * ppm * math.cos(el), 1),
        "pass": err < 1e-3,
    }


def cmd_camera(args) -> int:
    if args.width <= 0 or args.height <= 0 or args.ppm <= 0:
        print("ERROR: width, height and ppm must be positive", file=sys.stderr)
        return 2
    res = camera_numbers(args.width, args.height, args.ppm, args.azimuth, args.elevation)
    print(json.dumps(res, indent=2))
    if not res["pass"]:
        print(f"FAIL: not a 2:1 projection (axis error {res['ortho_axis_error_px']} px per metre)", file=sys.stderr)
        return 1
    return 0


def cmd_encode_walk(args) -> int:
    np, Image = need_numpy()
    from water_25d_utils import encode_walk_sdf

    raw = np.array(Image.open(args.raw).convert("RGB"))
    walkable = raw[:, :, 0] >= 128
    nav = encode_walk_sdf(walkable, raw[:, :, 1].astype(np.float32) / 4.0, raw[:, :, 2].astype(np.int32))
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(nav, "RGB").save(args.out)
    print(f"[ENCODE-WALK] {args.out} walkable_px={int(walkable.sum())}")
    return 0


def cmd_check_maps(args) -> int:
    np, Image = need_numpy()
    d = Path(args.maps_dir)
    if not d.is_dir():
        print(f"ERROR: {d} is not a directory", file=sys.stderr)
        return 2
    fails, info = [], {}
    ims = {}
    for name in MAP_FILES:
        f = d / name
        if not f.is_file():
            fails.append(f"missing {name}")
            continue
        ims[name] = Image.open(f)
    sizes = {n: im.size for n, im in ims.items()}
    if len(set(sizes.values())) > 1:
        fails.append(f"map sizes differ: {sizes}")
    if "02_hard_mask.png" in ims:
        m = np.array(ims["02_hard_mask.png"].convert("L"))
        bad = int(np.sum((m != 0) & (m != 255)))
        if bad:
            fails.append(f"02_hard_mask has {bad} px that are not 0 or 255")
    if "05_walk_nav.png" in ims:
        nav = np.array(ims["05_walk_nav.png"].convert("RGB"))
        ids = set(np.unique(nav[:, :, 2]).tolist())
        if ids - SURFACE_IDS:
            fails.append(f"05_walk_nav B has unknown surface ids {sorted(ids - SURFACE_IDS)}")
        walk = nav[:, :, 0] >= 128
        info["walkable_px"] = int(walk.sum())
        if not walk.any():
            fails.append("05_walk_nav has no walkable pixel")
        nonsurface = int(np.sum(walk & (nav[:, :, 2] == 0)))
        if nonsurface:
            fails.append(f"{nonsurface} walkable px have surface id 0")
    if "05_depth16.png" in ims:
        im = ims["05_depth16.png"]
        if im.mode != "RGBA":
            fails.append(f"05_depth16 must be RGBA, is {im.mode}")
        dep = np.array(im.convert("RGBA"))
        a = dep[:, :, 3]
        if int(np.sum((a != 0) & (a != 255))):
            fails.append("05_depth16 alpha is not binary")
        tags = set(np.unique(dep[:, :, 1][a == 255]).tolist())
        if tags - DEPTH_TAGS:
            fails.append(f"05_depth16 G has unknown tags {sorted(tags - DEPTH_TAGS)}")
        dirty = int(np.sum((a == 0) & np.any(dep[:, :, :3] != 0, axis=2)))
        if dirty:
            fails.append(f"{dirty} inactive depth px are not RGBA 0")
        D = dep[:, :, 0].astype(np.int32) * 256 + dep[:, :, 2].astype(np.int32)
        info["occluder_px"] = int((a == 255).sum())
        info["depth_max_px"] = int(D.max())
        if info["occluder_px"] and int(np.sum((a == 255) & (D == 0))):
            fails.append("occluder px with D == 0 (D = R*256 + B must be > 0 for occluders)")
        if "05_walk_nav.png" in ims:
            wall_walk = int(np.sum((nav[:, :, 0] >= 128) & (a == 255) & (dep[:, :, 1] == 0) & (nav[:, :, 2] == 200)))
            info["walkable_stone_under_solid_occluder_px"] = wall_walk
    if "06_water_map.png" in ims:
        w = np.array(ims["06_water_map.png"].convert("RGB"))
        info["water_px"] = int((w[:, :, 0] > 0).sum())
    meta = d / "06_scene_meta.json"
    if meta.is_file():
        try:
            cam = json.loads(meta.read_text(encoding="utf-8")).get("camera", {})
        except json.JSONDecodeError as exc:
            print(f"ERROR: {meta}: {exc}", file=sys.stderr)
            return 2
        if abs(float(cam.get("azimuth_deg", -1)) - 45.0) > 1e-6 or abs(float(cam.get("elevation_deg", -1)) - 30.0) > 1e-6:
            fails.append(f"06_scene_meta camera is {cam}, need azimuth 45 and elevation 30")
    else:
        fails.append("missing 06_scene_meta.json")
    print(json.dumps({"maps_dir": str(d), "sizes": {k: list(v) for k, v in sizes.items()}, **info, "pass": not fails}, indent=2))
    for f in fails:
        print(f"FAIL: {f}", file=sys.stderr)
    return 1 if fails else 0


def cmd_underbed(args) -> int:
    np, Image = need_numpy()
    from water_25d_utils import build_water_underbed

    master = np.array(Image.open(args.master).convert("RGB"))
    wmap = np.array(Image.open(args.water_map).convert("RGB"))
    if master.shape != wmap.shape:
        print("ERROR: master and water map differ in size", file=sys.stderr)
        return 2
    try:
        out, cleaned = build_water_underbed(master, wmap, lum_threshold=args.lum_threshold)
    except RuntimeError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(out, "RGB").save(args.out)
    print(f"[UNDERBED] {args.out} cleaned_px={cleaned} dry_diff=0")
    return 0


def cmd_contact_sheet(args) -> int:
    np, Image = need_numpy()
    im = Image.open(args.image).convert("RGB")
    w, h = im.size
    cols, rows = 3, 2
    tiles = []
    for r in range(rows):
        for c in range(cols):
            box = (c * w // cols, r * h // rows, (c + 1) * w // cols, (r + 1) * h // rows)
            crop = im.crop(box)
            if args.mark_x is not None and box[0] <= args.mark_x < box[2]:
                px = crop.load()
                for y in range(crop.size[1]):
                    px[args.mark_x - box[0], y] = (255, 0, 0)
            tiles.append(crop.resize((crop.size[0] * args.scale, crop.size[1] * args.scale), Image.Resampling.NEAREST))
    tw, th = tiles[0].size
    gap = 8
    sheet = Image.new("RGB", (cols * tw + (cols - 1) * gap, rows * th + (rows - 1) * gap), (20, 26, 35))
    for i, t in enumerate(tiles):
        r, c = divmod(i, cols)
        sheet.paste(t, (c * (tw + gap), r * (th + gap)))
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    sheet.save(args.out)
    print(f"[CONTACT-SHEET] {args.out} 6 panels at {args.scale * 100}%")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("camera")
    p.add_argument("--width", type=int, default=640)
    p.add_argument("--height", type=int, default=360)
    p.add_argument("--ppm", type=float, default=32.0)
    p.add_argument("--azimuth", type=float, default=45.0)
    p.add_argument("--elevation", type=float, default=30.0)
    p = sub.add_parser("encode-walk")
    p.add_argument("--raw", required=True, help="R>=128 walkable, G=elevation px*4, B=surface id")
    p.add_argument("--out", required=True)
    p = sub.add_parser("check-maps")
    p.add_argument("--maps-dir", required=True)
    p = sub.add_parser("underbed")
    p.add_argument("--master", required=True)
    p.add_argument("--water-map", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--lum-threshold", type=float, default=165.0)
    p = sub.add_parser("contact-sheet")
    p.add_argument("--image", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--scale", type=int, default=2)
    p.add_argument("--mark-x", type=int, default=None)
    args = ap.parse_args(argv)
    try:
        return {"camera": cmd_camera, "encode-walk": cmd_encode_walk, "check-maps": cmd_check_maps,
                "underbed": cmd_underbed, "contact-sheet": cmd_contact_sheet}[args.cmd](args)
    except FileNotFoundError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
