#!/usr/bin/env python3
"""Synthesise a 640x360 test scene for the pixel water and 2.5D layer tools, with optional planted defects.

Writes scene.png (frozen foam painted on), base_clean.png, water.png (every water type: swash, plunge
pool, calm lake, creek, ocean, rapid, waterfall), walk.png (signed distance field), depth.png (contract
encoded: hard, canopy, soft and foreground occluders), scene_meta.json and actor.png (24x40 RGBA) into --out.
Every distance channel comes from edt_2d. The fixture proves tools and engine ports, not looks.

  python3 scripts/make_fixture.py --out <dir> [--defect NAME]

Defects, each made to fail one gate:
  stray-island  walk: 36 px walkable patch in the sea          qa_walk_depth.py exits 1
  floor-leak    depth: hard occluder painted on open floor     qa_walk_depth.py exits 1
  elev-cliff    walk: 15 px elevation step on flat grass       qa_walk_depth.py exits 1
  bad-anchor    meta: an actor anchor in the lake              qa_walk_depth.py exits 1
  binary-walk   walk: binary R instead of a distance field     qa_walk_depth.py exits 1
  water-aa      water: anti-aliased water type edges           pixel_layer_utils.py check-water exits 1
  overclean     base_clean: repainted far beyond the foam      pixel_layer_utils.py compare --min-identical 95 exits 1
  corrupt-png   water.png with a flipped image data byte       every reader exits 2
  png16         water.png saved as 16-bit                      every reader exits 2
  interlaced    water.png flagged as Adam7 interlaced          every reader exits 2

Exit 0 written, 2 bad arguments. Stdlib only; never writes inside the skill folder unless told to.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import struct
import sys
import zlib

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
import pixel_layer_utils as u

W, H = 640, 360
DEFECTS = ("stray-island", "floor-leak", "elev-cliff", "bad-anchor", "binary-walk", "water-aa", "overclean", "corrupt-png", "png16", "interlaced")

GRASS, GRASS2 = (104, 150, 72), (92, 138, 66)
SAND, SAND_WET = (214, 190, 140), (196, 168, 118)
CLIFF, CLIFF2, ROCK = (112, 100, 92), (96, 86, 80), (128, 120, 112)
OCEAN_BED, REEF = (58, 140, 156), (44, 116, 134)
POOL_BED, CREEK_BED, PEBBLE = (72, 146, 150), (80, 150, 146), (58, 118, 120)
LAKE_BED, LAKE_DARK, LILY = (66, 118, 136), (38, 66, 88), (70, 140, 70)
FALL_BED = (120, 182, 190)
FOAM_STATIC = (236, 246, 244)
WOOD, WOOD2 = (150, 105, 60), (128, 88, 50)
STONE, STONE_SH = (160, 160, 170), (130, 130, 142)
TRUNK, CANOPY, CANOPY2, BUSH, VINE = (92, 62, 40), (46, 104, 54), (36, 88, 46), (84, 130, 60), (40, 76, 44)

N_COAST = (0.4472, 0.8944)
CREEK_A, CREEK_B = (352.0, 112.0), (178.0, 199.0)


def coast_sd(x: int, y: int) -> float:
    return (x - 360) * N_COAST[0] + (y - 360) * N_COAST[1]


def creek_param(x: int, y: int) -> tuple[float, float]:
    ax, ay = CREEK_A
    dx, dy = CREEK_B[0] - ax, CREEK_B[1] - ay
    ln = (dx * dx + dy * dy) ** 0.5
    t = ((x - ax) * dx + (y - ay) * dy) / (ln * ln)
    perp = abs((x - ax) * dy - (y - ay) * dx) / ln
    return t, perp


def bridge_coords(x: int, y: int) -> tuple[float, float]:
    cx = CREEK_A[0] + (CREEK_B[0] - CREEK_A[0]) * 0.72
    cy = CREEK_A[1] + (CREEK_B[1] - CREEK_A[1]) * 0.72
    d = (-0.8944, 0.4472)
    p = (0.4472, 0.8944)
    return (x - cx) * d[0] + (y - cy) * d[1], (x - cx) * p[0] + (y - cy) * p[1]


def build(defect: str | None) -> dict:
    n = W * H
    wtype = [0] * n
    scene = bytearray(n * 3)
    walk_ok = [True] * n
    elev = [0.0] * n
    surface = [160] * n
    occ = [False] * n
    occ_d = [0.0] * n
    canopy = [False] * n
    soft = [False] * n
    kind = [""] * n

    def put(i: int, col: tuple[int, int, int]) -> None:
        scene[i * 3 : i * 3 + 3] = bytes(col)

    for y in range(H):
        for x in range(W):
            i = y * W + x
            put(i, GRASS2 if u.bayer2(x, y) == 0.25 or u.px_hash(x, y) > 0.9 else GRASS)
            sd = coast_sd(x, y)
            if sd > 0:
                if u.in_ellipse(x, y, 560, 330, 10, 6):
                    put(i, ROCK)
                    walk_ok[i] = False
                    kind[i] = "rock"
                else:
                    wtype[i] = 192
                    put(i, REEF if (u.in_ellipse(x, y, 500, 322, 22, 8) or u.px_hash(x, y) > 0.93) else OCEAN_BED)
                    walk_ok[i] = False
                continue
            if sd > -16:
                wtype[i] = 32
                put(i, SAND_WET)
                surface[i] = 240
                continue
            if sd > -40:
                put(i, SAND)
                surface[i] = 80
                continue
            if 40 <= x <= 200 and y <= 150:
                if u.point_in_poly(x + 0.5, y + 0.5, [(84, 8), (156, 8), (158, 151), (82, 151)]) and not u.in_ellipse(x, y, 120, 70, 9, 7):
                    wtype[i] = 255
                    put(i, FALL_BED)
                else:
                    put(i, CLIFF2 if (x + 2 * y) % 11 == 0 else CLIFF)
                    kind[i] = "cliff"
                walk_ok[i] = False
                continue
            if y > 150 and u.in_ellipse(x, y, 120, 182, 64, 32):
                walk_ok[i] = False
                if u.in_ellipse(x, y, 165, 185, 6, 4):
                    put(i, ROCK)
                    kind[i] = "rock"
                else:
                    wtype[i] = 96
                    put(i, PEBBLE if u.px_hash(x, y) > 0.9 else POOL_BED)
                continue
            bu, bv = bridge_coords(x, y)
            if abs(bu) <= 6 and abs(bv) <= 16:
                s = (bv + 16) / 32
                elev[i] = 6.0 * 4.0 * s * (1.0 - s)
                surface[i] = 40
                put(i, WOOD2 if int(bu + 6) % 4 == 0 else WOOD)
                continue
            t, perp = creek_param(x, y)
            if 0.0 <= t <= 1.0 and perp <= 8.0:
                walk_ok[i] = False
                if u.in_ellipse(x, y, CREEK_A[0] + (CREEK_B[0] - CREEK_A[0]) * 0.5, CREEK_A[1] + (CREEK_B[1] - CREEK_A[1]) * 0.5, 4, 3):
                    put(i, ROCK)
                    kind[i] = "rock"
                else:
                    wtype[i] = 224 if 0.12 <= t <= 0.30 else 128
                    put(i, PEBBLE if u.px_hash(x, y) > 0.88 else CREEK_BED)
                continue
            if u.in_ellipse(x, y, 470, 88, 62, 28):
                walk_ok[i] = False
                if u.in_ellipse(x, y, 450, 92, 7, 3):
                    put(i, LILY)
                    kind[i] = "lily"
                else:
                    wtype[i] = 96
                    put(i, LAKE_DARK if y < 74 else LAKE_BED)
                continue

    for y in range(H):
        for x in range(W):
            i = y * W + x
            if 292 <= x <= 308 and 196 <= y <= 254:
                put(i, STONE_SH if x >= 304 else STONE)
                occ[i], occ_d[i] = True, 254.0
                if y >= 238:
                    walk_ok[i] = False
            if 412 <= x <= 428 and 190 <= y <= 202:
                walk_ok[i] = False
            if 416 <= x <= 424 and 168 <= y <= 202:
                put(i, TRUNK)
            elif u.in_ellipse(x, y, 420, 150, 30, 22):
                put(i, CANOPY2 if u.bayer2(x, y) == 0.75 else CANOPY)
            if u.in_ellipse(x, y, 230, 320, 12, 6):
                put(i, BUSH)
                occ[i], occ_d[i], soft[i] = True, 326.0, True
            if x <= 6 and 200 <= y <= 359:
                put(i, VINE)
                occ[i], occ_d[i] = True, 511.0

    tree = u.close_mask(u.flood_bg_extract(scene, 386, 124, 456, 206, lambda r, g, b: (r, g, b) in (GRASS, GRASS2)), 386, 124, 456, 206)
    for i in range(n):
        if tree[i]:
            occ[i], occ_d[i] = True, 202.0
            x, y = i % W, i // W
            canopy[i] = not (416 <= x <= 424 and 168 <= y <= 202)

    if defect == "floor-leak":
        for y in range(286, 297):
            for x in range(230, 271):
                i = y * W + x
                put(i, STONE)
                occ[i], occ_d[i], canopy[i], soft[i] = True, 300.0, False, False

    base_clean = bytearray(scene)
    seaward = u.edt_2d([wtype[i] != 192 and kind[i] != "rock" for i in range(n)], w=W, h=H)
    for i in range(n):
        x, y = i % W, i // W
        if wtype[i] == 192 and seaward[i] < 3.0 and u.bayer2(x, y) < 0.75:
            put(i, FOAM_STATIC)
        elif wtype[i] == 255 and u.px_hash(x, y) > 0.6 and (x % 7) < 2:
            put(i, FOAM_STATIC)
    if defect == "overclean":
        for i in range(n):
            if wtype[i] or scene[i * 3 : i * 3 + 3] == bytes(GRASS2):
                base_clean[i * 3 : i * 3 + 3] = bytes(GRASS if not wtype[i] else OCEAN_BED)

    water = bytearray(n * 3)
    is_water = [w != 0 for w in wtype]
    dry = [not v for v in is_water]
    bank = u.edt_2d(dry, w=W, h=H, max_dist=95.5)
    land = u.edt_2d([wtype[i] == 0 and coast_sd(i % W, i // W) <= 0 for i in range(n)], w=W, h=H, max_dist=95.5)
    sea = u.edt_2d([wtype[i] == 192 for i in range(n)], w=W, h=H, max_dist=32.0)
    obs = u.edt_2d([kind[i] in ("rock", "lily") for i in range(n)], w=W, h=H)
    plunge = u.edt_2d([wtype[i] == 255 and i // W >= 148 for i in range(n)], w=W, h=H)
    fall_edge = u.edt_2d([wtype[i] != 255 for i in range(n)], w=W, h=H)

    def c255(v: float) -> int:
        return max(0, min(255, int(round(v))))

    for i in range(n):
        wt = wtype[i]
        x, y = i % W, i // W
        g = b = 0
        if wt == 192:
            g, b = c255(64 + land[i] * 2), c255(obs[i] * 4)
        elif wt == 32:
            g, b = c255(64 - sea[i] * 2), c255(obs[i] * 4)
        elif wt == 255:
            g, b = c255((150 - y) / 0.4), c255(fall_edge[i] * 4)
        elif wt == 96:
            g = c255(64 + bank[i] * 2)
            b = 255 if y < 130 else c255(plunge[i] * 4)
        elif wt == 128:
            g, b = c255(64 + bank[i] * 2), c255(obs[i] * 4)
        water[i * 3 : i * 3 + 3] = bytes((wt, g, b))
    if defect == "water-aa":
        src = bytes(water)
        for y in range(1, H - 1):
            for x in range(1, W - 1):
                i = y * W + x
                nb = [src[(y * W + x + 1) * 3], src[(y * W + x - 1) * 3], src[((y + 1) * W + x) * 3]]
                if any(v != src[i * 3] for v in nb):
                    water[i * 3] = (src[i * 3] + nb[0] + nb[1] + nb[2]) // 4

    walk_bin = bytearray(n * 3)
    for i in range(n):
        walk_bin[i * 3 : i * 3 + 3] = bytes((255 if walk_ok[i] else 0, c255(elev[i] * 4), surface[i] if walk_ok[i] else 0))
    if defect == "stray-island":
        for y in range(337, 343):
            for x in range(600, 606):
                walk_bin[(y * W + x) * 3] = 255
    walk = walk_bin if defect == "binary-walk" else u.encode_walk_sdf(walk_bin, w=W, h=H)
    if defect == "elev-cliff":
        for y in range(230, 251):
            for x in range(470, 501):
                walk[(y * W + x) * 3 + 1] = 60

    depth = bytearray(n * 4)
    for i in range(n):
        if occ[i]:
            depth[i * 4 + 3] = 255
    depth = u.encode_depth_v2(depth, canopy_mask=canopy, soft_mask=soft, exact_depth=occ_d, w=W, h=H)

    meta = {
        "spawn": {"x": 330, "y": 300},
        "portals": [{"label": "east", "x": 620, "y": 150}],
        "actors": [{"id": "npc1", "x": 250, "y": 240}],
        "seats": [{"id": "bench", "x": 380, "y": 250, "approachX": 380, "approachY": 258}],
    }
    if defect == "bad-anchor":
        meta["actors"].append({"id": "npc_lake", "x": 470, "y": 100})
    return {"scene": scene, "base_clean": base_clean, "water": water, "walk": walk, "depth": depth, "meta": meta}


def actor_sprite() -> bytearray:
    sw, sh = 24, 40
    spr = bytearray(sw * sh * 4)
    for y in range(sh):
        for x in range(sw):
            col, a = None, 255
            if u.in_ellipse(x, y, 11.5, 7, 6, 6):
                col = (230, 190, 160)
            elif 13 <= y <= 30 and 5 <= x <= 18:
                col = (180, 60, 60) if x > 6 else (140, 46, 46)
                if x == 5 or x == 18:
                    a = 128
            elif 31 <= y <= 39 and (6 <= x <= 10 or 13 <= x <= 17):
                col = (60, 60, 90)
            if col:
                spr[(y * sw + x) * 4 : (y * sw + x) * 4 + 4] = bytes(col + (a,))
    return spr


def write_png16(path: Path, rgb: bytearray) -> None:
    rows = b"".join(b"\x00" + b"".join(bytes((v, v)) for v in rgb[y * W * 3 : (y + 1) * W * 3]) for y in range(H))

    def chunk(tag: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body))

    path.write_bytes(u.PNG_SIG + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 16, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--out", required=True)
    ap.add_argument("--defect", choices=DEFECTS)
    args = ap.parse_args(argv)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    d = build(args.defect)
    u.save_png(d["scene"], W, H, 3, out / "scene.png")
    u.save_png(d["base_clean"], W, H, 3, out / "base_clean.png")
    u.save_png(d["water"], W, H, 3, out / "water.png")
    u.save_png(d["walk"], W, H, 3, out / "walk.png")
    u.save_png(d["depth"], W, H, 4, out / "depth.png")
    u.save_png(actor_sprite(), 24, 40, 4, out / "actor.png")
    (out / "scene_meta.json").write_text(json.dumps(d["meta"], indent=2) + "\n", encoding="utf-8")
    wp = out / "water.png"
    if args.defect == "png16":
        write_png16(wp, d["water"])
    elif args.defect in ("corrupt-png", "interlaced"):
        raw = bytearray(wp.read_bytes())
        if args.defect == "corrupt-png":
            raw[len(raw) // 2] ^= 0x5A
        else:
            raw[28] = 1
            raw[29:33] = struct.pack(">I", zlib.crc32(bytes(raw[12:29])))
        wp.write_bytes(bytes(raw))
    print(f"Wrote fixture{' with defect ' + args.defect if args.defect else ''} -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
