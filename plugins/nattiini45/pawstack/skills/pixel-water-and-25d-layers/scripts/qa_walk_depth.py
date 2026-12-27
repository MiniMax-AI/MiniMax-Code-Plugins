#!/usr/bin/env python3
# Adapted from Pixel Barista (MIT), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, scripts/qa_walk_depth.py. Licence notice: NOTICE.md in this skill's folder.
"""Validate a walk map and depth map pair (2.5D layer contract) before wiring them into an engine.

Checks (thresholds are upstream's, in scene pixels):
  1. Floor leak: every `stride` px on walkable floor with SDF >= 2.5 px, actor depth D = y + elev_z; in the
     foot box [x-2..x+2, y-2..y] count hard occluder pixels (A > 128, G < 64) with 0.5 < D_px - D <= 12.
     More than 30 % of the box is a leak (feet clipped by an occluder painted on the floor).
  2. Components and anchors: 4-connected walkable components (R >= 128); components under 80 px that are
     not the main one are stray islands; spawn, portal, actor and seat anchors from --meta must be walkable
     and, when no other component reaches 80 px, inside the main one.
  3. Elevation cliffs: walkable neighbours 2 px apart whose elev_z = G / 4 differ by more than 6 px.
  4. Contract: walk R is a signed distance field (values in 1..126 and 129..254 both present); depth
     occluder pixels have G in {0, 128, 255} and B in {0, 255}.

  python3 scripts/qa_walk_depth.py <base.png> <walk.png> <depth.png> [--meta scene_meta.json] [--out qa.png] [--strict]

Prints a JSON report, then PASS, WARN or FAIL lines. Exit 0 pass (warnings allowed), 1 any failed check (with
--strict, warnings fail too), 2 usage error or unreadable input. Stdlib only.
"""
from __future__ import annotations

import argparse
from collections import deque
import json
from pathlib import Path
import sys

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
import pixel_layer_utils as u


def validate_scene(
    base_path: Path,
    walk_path: Path,
    depth_path: Path,
    meta_path: Path | None = None,
    out_qa_path: Path | None = None,
    stride: int = 4,
) -> dict:
    W, H, base = u.read_image(base_path, 3)
    walk = u.load_rgb(walk_path, W, H)
    depth = u.load_rgba(depth_path, W, H)

    # --- Check 4: contract ---
    r_vals = [walk[i * 3] for i in range(W * H)]
    walk_is_sdf = any(1 <= r <= 126 for r in r_vals) and any(129 <= r <= 254 for r in r_vals)
    depth_g_tags = set()
    depth_b_vals = set()
    canopy_px = 0
    solid_px = 0
    depth_bad_alpha = 0
    for i in range(W * H):
        o = i * 4
        if depth[o + 3] not in (0, 255):
            depth_bad_alpha += 1
        if depth[o + 3] > 128:
            depth_g_tags.add(depth[o + 1])
            depth_b_vals.add(depth[o + 2])
            if 96 <= depth[o + 1] <= 160:
                canopy_px += 1
            elif depth[o + 1] < 64:
                solid_px += 1
    depth_is_v2 = depth_g_tags.issubset({0, 128, 255}) and depth_b_vals.issubset({0, 255}) and depth_bad_alpha == 0

    # --- Check 2A: connected components ---
    comp = [-1] * (W * H)
    comp_sizes: list[int] = []
    for y in range(H):
        row = y * W
        for x in range(W):
            idx = row + x
            if walk[idx * 3] < 128 or comp[idx] >= 0:
                continue
            cid = len(comp_sizes)
            q: deque[tuple[int, int]] = deque([(x, y)])
            comp[idx] = cid
            sz = 0
            while q:
                cx, cy = q.popleft()
                sz += 1
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < W and 0 <= ny < H:
                        ni = ny * W + nx
                        if walk[ni * 3] >= 128 and comp[ni] < 0:
                            comp[ni] = cid
                            q.append((nx, ny))
            comp_sizes.append(sz)

    main_cid = max(range(len(comp_sizes)), key=lambda c: comp_sizes[c]) if comp_sizes else -1
    stray_islands = [(c, sz) for c, sz in enumerate(comp_sizes) if c != main_cid and sz < 80]
    major_islands = [(c, sz) for c, sz in enumerate(comp_sizes) if c != main_cid and sz >= 80]

    # --- Check 1: floor leak (coplanar hard occluder on walkable floor vs legitimate rear occlusion) ---
    clip_alerts: list[tuple[int, int, float, float]] = []
    rear_occ_samples = 0
    for y in range(12, H - 4, stride):
        for x in range(6, W - 6, stride):
            idx = y * W + x
            r = walk[idx * 3]
            if r < 128:
                continue
            sdf_in = (r - 128) * 0.5 if walk_is_sdf else 6.0
            if sdf_in < 2.5:
                continue
            elev = walk[idx * 3 + 1] * 0.25
            actor_d = float(y) + elev
            foot_total = 0
            foot_leak = 0
            for sy in range(y - 2, y + 1):
                srow = sy * W
                for sx in range(x - 2, x + 3):
                    foot_total += 1
                    do = (srow + sx) * 4
                    if depth[do + 3] > 128:
                        if depth[do + 1] >= 64:
                            continue
                        d_px = depth[do] * 2.0 + (1.0 if (depth_is_v2 and depth[do + 2] > 127) else 0.0)
                        delta_d = d_px - actor_d
                        if 0.5 < delta_d <= 12.0:
                            foot_leak += 1
                        elif delta_d > 12.0:
                            rear_occ_samples += 1
            ratio = foot_leak / max(1, foot_total)
            if ratio > 0.30:
                clip_alerts.append((x, y, round(ratio, 3), actor_d))

    # --- Check 3: elevation cliffs ---
    elev_alerts: list[tuple[int, int, float]] = []
    for y in range(2, H - 2, 2):
        row = y * W
        for x in range(2, W - 2, 2):
            idx = row + x
            if walk[idx * 3] < 128:
                continue
            ez = walk[idx * 3 + 1] * 0.25
            for dx, dy in ((2, 0), (0, 2)):
                ni = (y + dy) * W + (x + dx)
                if walk[ni * 3] >= 128:
                    dz = abs(ez - walk[ni * 3 + 1] * 0.25)
                    if dz > 6.0:
                        elev_alerts.append((x, y, dz))

    # --- Check 2B: anchors (spawn / portals / actors / seats) ---
    anchor_alerts: list[dict] = []
    anchor_checked = 0
    if meta_path is not None:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        anchors: list[tuple[str, float, float]] = []
        if meta.get("spawn"):
            anchors.append(("spawn", meta["spawn"]["x"], meta["spawn"]["y"]))
        for p in meta.get("portals", []):
            anchors.append((f"portal:{p.get('label', p.get('to', '?'))}", p["x"], p["y"]))
        for a in meta.get("actors", []):
            anchors.append((f"npc:{a.get('id', '?')}", a["x"], a["y"]))
        for s in meta.get("seats", []):
            anchors.append((f"seat:{s.get('id', '?')}", s.get("approachX", s["x"]), s.get("approachY", s["y"])))
        for label, ax, ay in anchors:
            anchor_checked += 1
            ix = max(0, min(W - 1, int(round(ax))))
            iy = max(0, min(H - 1, int(round(ay))))
            idx = iy * W + ix
            r = walk[idx * 3]
            c = comp[idx]
            sdf_val = (r - 128) * 0.5 if walk_is_sdf else (10.0 if r >= 128 else -10.0)
            if r < 128:
                anchor_alerts.append({"anchor": label, "x": ix, "y": iy, "issue": "NOT_WALKABLE", "sdf": sdf_val})
            elif c != main_cid and len(major_islands) == 0:
                anchor_alerts.append({"anchor": label, "x": ix, "y": iy, "issue": f"DISCONNECTED_COMP_{c}", "sdf": sdf_val})

    # --- Overlay: green walkable tint with SDF contours, teal canopy, amber hard occluders, alert crosses ---
    if out_qa_path:
        vis = bytearray(base)
        for y in range(H):
            row = y * W
            for x in range(W):
                idx = row + x
                o3 = idx * 3
                o4 = idx * 4
                r, g, b = vis[o3], vis[o3 + 1], vis[o3 + 2]
                wr = walk[o3]
                if wr >= 128:
                    dist_in = (wr - 128) * 0.5 if walk_is_sdf else 10.0
                    if walk_is_sdf and dist_in < 1.2:
                        r, g, b = 120, 255, 160
                    elif walk_is_sdf and (int(dist_in) % 8 == 0) and dist_in >= 7.5:
                        r = int(r * 0.72 + 45)
                        g = min(255, int(g * 0.72 + 95))
                        b = int(b * 0.72 + 65)
                    else:
                        g = min(255, int(g * 0.85 + 34))
                if depth[o4 + 3] > 128:
                    tag = depth[o4 + 1]
                    if 96 <= tag <= 160:
                        r = int(r * 0.52 + 25)
                        g = min(255, int(g * 0.52 + 120))
                        b = min(255, int(b * 0.52 + 135))
                    else:
                        r = min(255, int(r * 0.58 + 115))
                        g = int(g * 0.58 + 30)
                        b = int(b * 0.58 + 18)
                vis[o3], vis[o3 + 1], vis[o3 + 2] = r, g, b

        def draw_cross(cx: int, cy: int, col: tuple[int, int, int], rad: int = 3) -> None:
            for d in range(-rad, rad + 1):
                for px, py in ((cx + d, cy), (cx, cy + d)):
                    if 0 <= px < W and 0 <= py < H:
                        o = (py * W + px) * 3
                        vis[o], vis[o + 1], vis[o + 2] = col

        for cx, cy, _, _ in clip_alerts:
            draw_cross(cx, cy, (255, 36, 180), rad=2)
        for cx, cy, _ in elev_alerts:
            draw_cross(cx, cy, (255, 220, 40), rad=2)
        for al in anchor_alerts:
            draw_cross(al["x"], al["y"], (255, 30, 30), rad=4)

        u.save_png(vis, W, H, 3, out_qa_path, scale=2)

    return {
        "scene": walk_path.stem,
        "size": [W, H],
        "walk_is_sdf": walk_is_sdf,
        "depth_is_v2": depth_is_v2,
        "depth_bad_alpha_px": depth_bad_alpha,
        "solid_occluder_px": solid_px,
        "canopy_xray_px": canopy_px,
        "components": len(comp_sizes),
        "main_comp_px": comp_sizes[main_cid] if main_cid >= 0 else 0,
        "major_extra_comps": major_islands,
        "stray_islands": len(stray_islands),
        "leg_clip_alerts": len(clip_alerts),
        "leg_clip_samples": clip_alerts[:6],
        "rear_occlusion_samples": rear_occ_samples,
        "elev_cliff_alerts": len(elev_alerts),
        "elev_cliff_samples": elev_alerts[:6],
        "anchors_checked": anchor_checked,
        "anchor_alerts": anchor_alerts,
    }


def verdict(res: dict) -> tuple[list[str], list[str]]:
    fails: list[str] = []
    warns: list[str] = []
    if not res["walk_is_sdf"]:
        fails.append("walk R is binary, not a signed distance field (run pixel_layer_utils.py encode-walk)")
    if not res["depth_is_v2"]:
        fails.append(f"depth occluders carry G tags outside {{0,128,255}} or B outside {{0,255}}, or {res['depth_bad_alpha_px']} px have alpha other than 0 or 255")
    if res["main_comp_px"] == 0:
        fails.append("no walkable pixels (walk R >= 128 nowhere)")
    if res["stray_islands"]:
        fails.append(f"{res['stray_islands']} stray walkable island(s) under 80 px")
    if res["leg_clip_alerts"]:
        fails.append(f"{res['leg_clip_alerts']} floor-leak spots, first {res['leg_clip_samples'][:3]}")
    if res["elev_cliff_alerts"]:
        fails.append(f"{res['elev_cliff_alerts']} elevation steps over 6 px, first {res['elev_cliff_samples'][:3]}")
    for al in res["anchor_alerts"]:
        fails.append(f"anchor {al['anchor']} at ({al['x']},{al['y']}): {al['issue']}")
    if res["major_extra_comps"]:
        warns.append(f"{len(res['major_extra_comps'])} walkable component(s) of 80 px or more apart from the main one: {res['major_extra_comps']}; link them (bridge, portal) or justify")
    return fails, warns


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("base")
    ap.add_argument("walk")
    ap.add_argument("depth")
    ap.add_argument("--meta", help="scene_meta.json with spawn, portals, actors, seats")
    ap.add_argument("--out", help="overlay PNG (2x)")
    ap.add_argument("--stride", type=int, default=4)
    ap.add_argument("--strict", action="store_true", help="warnings fail too")
    args = ap.parse_args(argv)
    meta = Path(args.meta) if args.meta else None
    if meta is not None and not meta.is_file():
        print(f"ERROR: {meta}: not a file", file=sys.stderr)
        return 2
    try:
        res = validate_scene(Path(args.base), Path(args.walk), Path(args.depth), meta, Path(args.out) if args.out else None, args.stride)
    except (u.PngError, ValueError, KeyError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(res, ensure_ascii=False, indent=2))
    fails, warns = verdict(res)
    for m in warns:
        print(f"WARN: {m}")
    for m in fails:
        print(f"FAIL: {m}")
    if not fails:
        print("PASS: walk and depth layers meet the contract")
    return 1 if fails or (args.strict and warns) else 0


if __name__ == "__main__":
    sys.exit(main())
