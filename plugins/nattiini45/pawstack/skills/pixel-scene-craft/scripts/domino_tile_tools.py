#!/usr/bin/env python3
# Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, scripts/domino_tile_tools.py. Licence notice: NOTICE.md in this skill's folder.
"""Mode B (pure-2D) 640x360 domino tools: 3x3 chain-locked 256x144 tiles at 5.25x.

  grid             Downsample a step-1 shell to 640x360 and draw a 64x36 red coordinate grid at 2x.
  hybrid-guide     1344x756 guide for a 256x144 tile: nearest-neighbour on finished top/right
                   overlap strips, smooth resample on the raw shell.
  verify-composite Box-downsample a generated tile to 256x144, measure (dx,dy) shift and MAE
                   on the anchor box, and composite onto the 640x360 master when shift is (+0,+0).
  seam-audit       1920x1080 nearest-neighbour master, optional 2x side-by-side, and a 300%
                   four-junction seam contact sheet.

Upstream piped raw RGB through ImageMagick; this port uses Pillow. ImageMagick's Mitchell
filter has no Pillow equivalent, so smooth resampling uses Pillow BICUBIC; Point = NEAREST,
Box = BOX. Exit 0 = done, 1 = verify-composite shift is not (+0,+0) (nothing written
unless --force), 2 = usage or input error.
"""
import argparse
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    print("ERROR: needs Pillow: uv run --with pillow python3 scripts/domino_tile_tools.py ...", file=sys.stderr)
    sys.exit(2)

W, H = 640, 360
TW, TH = 256, 144
SMOOTH = Image.Resampling.BICUBIC
POINT = Image.Resampling.NEAREST
BG = (20, 26, 35)


def load_rgb(path: str, size=None) -> Image.Image:
    im = Image.open(path).convert("RGB")
    if size and im.size != size:
        raise ValueError(f"{path} is {im.size[0]}x{im.size[1]}, expected {size[0]}x{size[1]}")
    return im


def cmd_grid(args) -> int:
    shell = load_rgb(args.src).resize((W, H), SMOOTH)
    shell.save(args.out_640)
    g = shell.copy()
    px = g.load()
    for x in range(0, W, 64):
        for y in range(H):
            px[x, y] = (255, 80, 80)
    for y in range(0, H, 36):
        for x in range(W):
            px[x, y] = (255, 80, 80)
    g.resize((1280, 720), POINT).save(args.out_grid)
    print(f"Saved 640px shell ({args.out_640}) and 2x grid ({args.out_grid})")
    return 0


def _scale_crop(src: Image.Image, cw: int, ch: int, cx: int, cy: int, flt) -> Image.Image:
    return src.crop((cx, cy, cx + cw, cy + ch)).resize((round(cw * 5.25), round(ch * 5.25)), flt)


def cmd_hybrid_guide(args) -> int:
    canvas = load_rgb(args.canvas)
    x0, y0, top_h, right_w = args.x0, args.y0, args.point_top, args.point_right
    if not (0 <= top_h < TH and 0 <= right_w < TW) or x0 + TW > canvas.size[0] or y0 + TH > canvas.size[1] or min(x0, y0) < 0:
        raise ValueError("tile or point strips do not fit the canvas")
    out = Image.new("RGB", (round(TW * 5.25), round(TH * 5.25)))
    # Paste order mirrors upstream's append layout: top strip, then bottom-left, then bottom-right.
    if top_h:
        out.paste(_scale_crop(canvas, TW, top_h, x0, y0, POINT), (0, 0))
    y_off = round(top_h * 5.25)
    left = _scale_crop(canvas, TW - right_w, TH - top_h, x0, y0 + top_h, SMOOTH)
    out.paste(left, (0, y_off))
    if right_w:
        out.paste(_scale_crop(canvas, right_w, TH - top_h, x0 + TW - right_w, y0 + top_h, POINT), (left.size[0], y_off))
    if out.size != (1344, 756):
        out = out.resize((1344, 756), POINT)
    out.save(args.out)
    print(f"Hybrid guide saved: {args.out} ({out.size[0]}x{out.size[1]}, top_point={top_h}, right_point={right_w})")
    return 0


def cmd_verify_composite(args) -> int:
    ref = load_rgb(args.canvas, (W, H))
    tile = load_rgb(args.tile_raw).resize((TW, TH), Image.Resampling.BOX)
    tile.save(args.tile_256)
    rp, tp = ref.load(), tile.load()
    x0, y0 = args.x0, args.y0
    ax0, ay0, ax1, ay1 = args.anchor_box
    best = (1e18, 0, 0)
    for dy in range(-4, 5):
        for dx in range(-4, 5):
            s = n = 0
            for ty in range(ay0, ay1, 2):
                ry = y0 + ty + dy
                if not 0 <= ry < H:
                    continue
                for tx in range(ax0, ax1, 2):
                    rx = x0 + tx + dx
                    if not 0 <= rx < W:
                        continue
                    a, b = tp[tx, ty], rp[rx, ry]
                    s += abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2])
                    n += 1
            sc = s / max(1, n)
            if sc < best[0]:
                best = (sc, dx, dy)
    mae, dx, dy = best
    print(f"Measured shift: ({dx:+d}, {dy:+d}) MAE={mae:.2f}")
    if (dx, dy) != (0, 0) and not args.force:
        print(f"FAIL: shift ({dx:+d},{dy:+d}) is not (+0,+0); master not written", file=sys.stderr)
        return 1
    out = ref.copy()
    op = out.load()
    px0, py0, px1, py1 = args.paste_box
    for ty in range(py0, py1):
        ry = y0 + ty + dy
        if not 0 <= ry < H:
            continue
        for tx in range(px0, px1):
            rx = x0 + tx + dx
            if 0 <= rx < W:
                op[rx, ry] = tp[tx, ty]
    out.save(args.out)
    print(f"Composited master saved: {args.out}")
    return 0


def _hcat(a: Image.Image, b: Image.Image, gap: int) -> Image.Image:
    out = Image.new("RGB", (a.size[0] + gap + b.size[0], max(a.size[1], b.size[1])), BG)
    out.paste(a, (0, 0))
    out.paste(b, (a.size[0] + gap, 0))
    return out


def _vcat(a: Image.Image, b: Image.Image, gap: int) -> Image.Image:
    out = Image.new("RGB", (max(a.size[0], b.size[0]), a.size[1] + gap + b.size[1]), BG)
    out.paste(a, (0, 0))
    out.paste(b, (0, a.size[1] + gap))
    return out


def cmd_seam_audit(args) -> int:
    master = load_rgb(args.master, (W, H))
    master.resize((1920, 1080), POINT).save(args.out_1080p)
    if args.ref_640 and args.out_compare:
        c1 = load_rgb(args.ref_640).resize((1280, 720), POINT)
        _hcat(c1, master.resize((1280, 720), POINT), 16).save(args.out_compare)
    crops = [master.crop((cx, cy, cx + 120, cy + 90)).resize((360, 270), POINT) for cx, cy in ((140, 88), (335, 88), (136, 196), (340, 196))]
    _vcat(_hcat(crops[0], crops[1], 10), _hcat(crops[2], crops[3], 10), 10).save(args.out_audit)
    print(f"Saved 1080p ({args.out_1080p}) and 300% seam audit ({args.out_audit})")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Mode B 5.25x domino tile tools")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("grid")
    p.add_argument("--src", required=True)
    p.add_argument("--out-640", required=True)
    p.add_argument("--out-grid", required=True)
    p.set_defaults(func=cmd_grid)
    p = sub.add_parser("hybrid-guide")
    p.add_argument("--canvas", required=True)
    p.add_argument("--x0", type=int, required=True)
    p.add_argument("--y0", type=int, required=True)
    p.add_argument("--point-top", type=int, default=0)
    p.add_argument("--point-right", type=int, default=0)
    p.add_argument("--out", required=True)
    p.set_defaults(func=cmd_hybrid_guide)
    p = sub.add_parser("verify-composite")
    p.add_argument("--canvas", required=True)
    p.add_argument("--tile-raw", required=True)
    p.add_argument("--tile-256", required=True)
    p.add_argument("--x0", type=int, required=True)
    p.add_argument("--y0", type=int, required=True)
    p.add_argument("--anchor-box", type=int, nargs=4, default=[8, 8, 248, 136], metavar=("X0", "Y0", "X1", "Y1"))
    p.add_argument("--paste-box", type=int, nargs=4, default=[0, 0, 256, 144], metavar=("X0", "Y0", "X1", "Y1"))
    p.add_argument("--out", required=True)
    p.add_argument("--force", action="store_true")
    p.set_defaults(func=cmd_verify_composite)
    p = sub.add_parser("seam-audit")
    p.add_argument("--master", required=True)
    p.add_argument("--out-1080p", required=True)
    p.add_argument("--out-audit", required=True)
    p.add_argument("--ref-640", default=None)
    p.add_argument("--out-compare", default=None)
    p.set_defaults(func=cmd_seam_audit)
    args = ap.parse_args(argv)
    try:
        return args.func(args)
    except (ValueError, FileNotFoundError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
