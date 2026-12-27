#!/usr/bin/env python3
"""Write an engine-neutral JSON atlas for a sprite sheet built by assemble_sheet.py.

The atlas is TexturePacker "JSON Hash" (the layout Aseprite exports with --format json-hash):
one entry per cell under "frames" with its rectangle, duration and pivot (the ground point
between the feet), "meta.frameTags" for each direction row, plus "animations" (frame-name
lists for PixiJS) and "meta.pixelArt" (cell, footY, nearest filtering, no mipmaps, no
lossy compression, pixels per unit). Phaser 3 and PixiJS load it directly; Godot, Unity
and Unreal read it through an Aseprite/TexturePacker importer or the short mapping in
references/engine-adapters.md.

  python3 scripts/sheet_atlas.py <sheet.meta.json> [--out <atlas.json>] [--cycle walk] [--ppu 32]

Reads the PNG header beside the meta file and fails (exit 1) when the image size does not
equal cols x cell by rows x cell or the meta's sheetSize. Exit 2 on bad input. Stdlib only.
"""
from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path

FOOT_Y = {"chibi_32": 27, "cozy_48": 40, "studio_64": 58, "heroic_128": 110, "side_chibi_64": 59, "quad_pet_64": 51, "action_64": 58}


def png_size(path: Path) -> tuple[int, int]:
    head = path.read_bytes()[:24]
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        raise ValueError(f"{path}: not a PNG file")
    return struct.unpack(">II", head[16:24])


def build_atlas(meta: dict, image: Path, cycle: str, ppu: int, foot_y: int | None) -> tuple[dict, list[str]]:
    cell_w, cell_h = (int(v) for v in meta["cellSize"])
    cols = int(meta["cols"])
    rows = [str(r) for r in meta["rows"]]
    archetype = str(meta.get("archetype", ""))
    foot = foot_y if foot_y is not None else FOOT_Y.get(archetype)
    if foot is None:
        raise ValueError(f"unknown archetype {archetype!r}: pass --foot-y")
    duration = int(meta.get("frameDurationMs") or round(1000 / float(meta.get("recommendedFps") or 10)))
    w, h = png_size(image)
    problems = []
    if (w, h) != (cols * cell_w, len(rows) * cell_h):
        problems.append(f"image is {w}x{h}, expected {cols * cell_w}x{len(rows) * cell_h} ({cols} x {len(rows)} cells of {cell_w}x{cell_h})")
    if "sheetSize" in meta and [w, h] != [int(v) for v in meta["sheetSize"]]:
        problems.append(f"image is {w}x{h}, meta sheetSize is {meta['sheetSize']}")
    if not 0 < foot <= cell_h:
        problems.append(f"footY {foot} outside the {cell_h}px cell")
    stem = image.stem
    frames, tags, animations = {}, [], {}
    for r, direction in enumerate(rows):
        names = []
        for c in range(cols):
            name = f"{stem}_{direction}_{c}"
            names.append(name)
            frames[name] = {
                "frame": {"x": c * cell_w, "y": r * cell_h, "w": cell_w, "h": cell_h},
                "rotated": False,
                "trimmed": False,
                "spriteSourceSize": {"x": 0, "y": 0, "w": cell_w, "h": cell_h},
                "sourceSize": {"w": cell_w, "h": cell_h},
                "pivot": {"x": 0.5, "y": round(foot / cell_h, 6)},
                "anchor": {"x": 0.5, "y": round(foot / cell_h, 6)},
                "duration": duration,
            }
        tag = f"{cycle}_{direction}"
        tags.append({"name": tag, "from": r * cols, "to": r * cols + cols - 1, "direction": "forward"})
        animations[tag] = names
    atlas = {
        "frames": frames,
        "animations": animations,
        "meta": {
            "app": "pawstack pixel-character-craft sheet_atlas.py",
            "version": "1",
            "image": image.name,
            "format": "RGBA8888",
            "size": {"w": w, "h": h},
            "scale": "1",
            "frameTags": tags,
            "pixelArt": {
                "perspective": meta.get("perspective"),
                "archetype": archetype,
                "cell": [cell_w, cell_h],
                "footY": foot,
                "pivotPx": [cell_w // 2, foot],
                "frameDurationMs": duration,
                "loop": cycle not in ("jump",),
                "filter": "nearest",
                "mipmaps": False,
                "compression": "none",
                "pixelsPerUnit": ppu,
            },
        },
    }
    return atlas, problems


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("meta", help="<sheet>.meta.json written by assemble_sheet.py --emit-meta")
    ap.add_argument("--image", help="sheet PNG (default: the meta's output, or <meta stem>.png beside it)")
    ap.add_argument("--out", help="atlas path (default: <sheet>.atlas.json beside the PNG)")
    ap.add_argument("--cycle", default="anim", help="animation name used in tags, e.g. walk, run, idle")
    ap.add_argument("--ppu", type=int, default=32, help="pixels per world unit to record (default 32)")
    ap.add_argument("--foot-y", type=int, default=None, help="override the archetype's foot row")
    args = ap.parse_args(argv)
    meta_path = Path(args.meta)
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if args.image:
            image = Path(args.image)
        else:
            image = meta_path.with_name(meta_path.name.replace(".meta.json", ".png"))
            if not image.is_file() and meta.get("output"):
                image = Path(meta["output"])
        atlas, problems = build_atlas(meta, image, args.cycle, args.ppu, args.foot_y)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    for p in problems:
        print(f"FAIL: {p}", file=sys.stderr)
    if problems:
        return 1
    out = Path(args.out) if args.out else image.with_name(image.stem + ".atlas.json")
    out.write_text(json.dumps(atlas, indent=1) + "\n", encoding="utf-8")
    print(f"OK: {out} ({len(atlas['frames'])} frames, {len(atlas['meta']['frameTags'])} tags)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
