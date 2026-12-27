#!/usr/bin/env python3
# Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, scripts/domino_v52.py and scripts/atomic_domino.py. Licence notice: NOTICE.md in this skill's folder.
"""Domino tile engine for 2:1 isometric pixel scenes: overlapping 256x144 tiles at 5.25x.

  python3 scripts/domino_v52.py init --guide <01_color.png> --out <work> [--hard-mask <02_hard_mask.png>] [--double-key]
  python3 scripts/domino_v52.py guide --work <work> --tile C0
  python3 scripts/domino_v52.py commit --work <work> --tile C0 --raw <generated.png> [--max-shift 3] [--extract median]
  python3 scripts/domino_v52.py restitch --work <work> --out <Master.png> [--margin 12]
  python3 scripts/domino_v52.py scan-seams --image <Master.png>
  python3 scripts/domino_v52.py bridge-guide | bridge-apply ...      (seam bridge, tile-local patch_roi)
  python3 scripts/domino_v52.py patch-guide | patch-apply ...        (1:1 surgical patch, 200x200 -> 1000x1000)
  python3 scripts/domino_v52.py lock-master --master <png> --out-json <lock> [--chmod-readonly]
  python3 scripts/domino_v52.py verify-layers --master <ro.png> --working <work.png> --manifest <manifest>

Every command that writes into a work dir holds an exclusive lock on <work>/.domino.lock
(fcntl on POSIX, msvcrt on Windows), so parallel wavefront workers can share one work dir.
Exit 0 = pass, 1 = a gate failed (nothing is committed on a failed gate unless --force),
2 = usage or input error. Needs numpy and Pillow.
"""

from __future__ import annotations

import argparse
import contextlib
import hashlib
import json
import os
import stat
import sys
from pathlib import Path
from typing import Dict, List, Tuple

sys.path.insert(0, str(Path(__file__).resolve().parent))

try:
    import numpy as np
    from PIL import Image, ImageFilter
except ImportError:
    print("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/domino_v52.py ...", file=sys.stderr)
    sys.exit(2)


class UsageError(Exception):
    pass


class GateFail(Exception):
    pass


@contextlib.contextmanager
def work_lock(work: Path):
    work.mkdir(parents=True, exist_ok=True)
    with open(work / ".domino.lock", "a+b") as lf:
        if os.name == "nt":
            import msvcrt
            lf.seek(0)
            while True:
                try:
                    msvcrt.locking(lf.fileno(), msvcrt.LK_LOCK, 1)
                    break
                except OSError:
                    continue
            try:
                yield
            finally:
                lf.seek(0)
                msvcrt.locking(lf.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(lf, fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(lf, fcntl.LOCK_UN)


TILE_W = 256
TILE_H = 144
SCALE_W = 1344
SCALE_H = 756


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def build_tile_plan(canvas_w: int, canvas_h: int) -> List[Dict]:
    """Build outward spiral overlapping 256x144 tile grid (min 36px overlap)."""
    def axis_starts(total: int, span: int, min_overlap: int) -> List[int]:
        if total <= span:
            return [0]
        step = span - min_overlap
        n = int(np.ceil((total - span) / step)) + 1
        return [int(round(i * (total - span) / (n - 1))) for i in range(n)]

    xs = axis_starts(canvas_w, TILE_W, 48)
    ys = axis_starts(canvas_h, TILE_H, 36)
    cx, cy = (canvas_w - TILE_W) / 2.0, (canvas_h - TILE_H) / 2.0

    # Place center seed C0 first, then sort remaining outward by distance from center
    raw = []
    for r, y in enumerate(ys):
        for c, x in enumerate(xs):
            d = (x - cx) ** 2 + (y - cy) ** 2
            raw.append((d, r, c, x, y))
    raw.sort(key=lambda t: (t[0], t[1], t[2]))

    tiles = []
    for idx, (_, r, c, x, y) in enumerate(raw):
        name = "C0" if idx == 0 else f"T{idx}"
        tiles.append({"name": name, "ox": int(x), "oy": int(y), "row": r, "col": c, "committed": False})
    return tiles


def make_double_key_guide(color_im: Image.Image, hard_mask: np.ndarray | None, blur_radius: float = 2.2) -> Image.Image:
    """
    Double-key preprocessor for natural exteriors:
    Softly blurs organic foliage/rock/grass zones (breaking sharp 3D CAD edges so the generator
    invents its own micro-texture) while keeping hard architectural props razor-sharp.
    """
    rgb = np.array(color_im.convert("RGB"), dtype=np.float32)
    blurred = np.array(color_im.convert("RGB").filter(ImageFilter.GaussianBlur(radius=blur_radius)), dtype=np.float32)
    # Subtle hue-shifted cool plum-indigo lift in deep shadows to prevent grey 3D murk
    lum = 0.299 * blurred[:, :, 0] + 0.587 * blurred[:, :, 1] + 0.114 * blurred[:, :, 2]
    shadow_w = np.clip((110.0 - lum) / 110.0, 0.0, 1.0)[..., None]
    plum_tint = np.array([6.0, -4.0, 14.0], dtype=np.float32)
    blurred = np.clip(blurred + shadow_w * plum_tint, 0, 255)

    if hard_mask is not None:
        m = (hard_mask > 127)[..., None]
        out = np.where(m, rgb, blurred)
    else:
        out = blurred
    return Image.fromarray(out.astype(np.uint8), "RGB")


def extract_tile_256x144(raw_path: Path, method: str = "box") -> Tuple[Image.Image, float | None]:
    """Extract logical 256x144 tile from a 16:9 generator output via Box downsample or phase-locked 3x3 median."""
    if method == "median":
        from asset_extractor_v2 import extract_virtual_grid

        raw_rgb = np.array(Image.open(raw_path).convert("RGB"))
        snapped, mad = extract_virtual_grid(raw_rgb, TILE_W, TILE_H)
        return Image.fromarray(snapped, "RGB"), mad
    return box_extract_256x144(raw_path), None


def apply_shift_edge_pad(arr: np.ndarray, dx: int, dy: int) -> np.ndarray:
    """Shift an HxWxC tile by (dx, dy) using edge-pixel replication instead of #000000 zero padding."""
    if dx == 0 and dy == 0:
        return arr.copy()
    h, w = arr.shape[:2]
    ys = np.clip(np.arange(h) - dy, 0, h - 1)
    xs = np.clip(np.arange(w) - dx, 0, w - 1)
    return arr[np.ix_(ys, xs)]


def box_extract_256x144(raw_path: Path) -> Image.Image:
    """Exact Box downsample any 16:9 generator output (1344x756 or 2K) to logical 256x144."""
    im = Image.open(raw_path).convert("RGB")
    if im.size != (SCALE_W, SCALE_H):
        im = im.resize((SCALE_W, SCALE_H), Image.Resampling.BOX)
    return im.resize((TILE_W, TILE_H), Image.Resampling.BOX)


def find_best_shift(
    cand: np.ndarray,
    canvas: np.ndarray,
    locked_mask: np.ndarray,
    ox: int,
    oy: int,
    max_shift: int = 12,
) -> Tuple[int, int, float]:
    """Search integer shifts (dx, dy) maximizing overlap agreement with locked canvas."""
    h, w = cand.shape[:2]
    ref_crop = canvas[oy : oy + h, ox : ox + w].astype(np.float32)
    m_crop = locked_mask[oy : oy + h, ox : ox + w]
    if not np.any(m_crop):
        return 0, 0, 0.0

    cand_f = cand.astype(np.float32)
    best = (0, 0, 1e9)
    for dy in range(-max_shift, max_shift + 1):
        for dx in range(-max_shift, max_shift + 1):
            y0_c = max(0, -dy)
            y1_c = min(h, h - dy)
            x0_c = max(0, -dx)
            x1_c = min(w, w - dx)
            y0_r = max(0, dy)
            y1_r = min(h, h + dy)
            x0_r = max(0, dx)
            x1_r = min(w, w + dx)

            sub_m = m_crop[y0_r:y1_r, x0_r:x1_r]
            if int(sub_m.sum()) < 64:
                continue
            diff = np.abs(cand_f[y0_c:y1_c, x0_c:x1_c][sub_m] - ref_crop[y0_r:y1_r, x0_r:x1_r][sub_m])
            mae = float(diff.mean())
            if mae < best[2]:
                best = (dx, dy, mae)
    return best


def find_guide_shift(cand: np.ndarray, guide: np.ndarray, ox: int, oy: int, max_shift: int) -> Tuple[int, int]:
    """Shift of an anchor-less tile against its guide crop, on z-scored luminance so paint colour does not matter."""
    h, w = cand.shape[:2]

    def lum(a: np.ndarray) -> np.ndarray:
        g = a.astype(np.float32) @ np.array([0.299, 0.587, 0.114], np.float32)
        return (g - g.mean()) / (g.std() + 1e-6)

    c, r = lum(cand), lum(guide[oy : oy + h, ox : ox + w])

    def err(dx: int, dy: int) -> float:
        a = c[max(0, -dy) : min(h, h - dy), max(0, -dx) : min(w, w - dx)]
        b = r[max(0, dy) : min(h, h + dy), max(0, dx) : min(w, w + dx)]
        return float(np.abs(a - b).mean())

    best = (0, 0, err(0, 0))
    for dy in range(-max_shift - 1, max_shift + 2):
        for dx in range(-max_shift - 1, max_shift + 2):
            e = err(dx, dy)
            if e < best[2] - 1e-3:
                best = (dx, dy, e)
    return best[0], best[1]


def dp_seam_vertical(err: np.ndarray, margin: int = 10) -> np.ndarray:
    """Minimum-cost vertical seam strictly inside [margin, W-1-margin]"""
    h, w = err.shape
    lo = min(margin, max(0, w // 3))
    hi = max(lo + 1, w - lo)
    sub = err[:, lo:hi].copy()
    sw = sub.shape[1]
    dp = np.zeros_like(sub, dtype=np.float64)
    ptr = np.zeros_like(sub, dtype=np.int32)
    dp[0] = sub[0]
    for y in range(1, h):
        for x in range(sw):
            c_lo = max(0, x - 1)
            c_hi = min(sw, x + 2)
            idx = c_lo + int(np.argmin(dp[y - 1, c_lo:c_hi]))
            dp[y, x] = sub[y, x] + dp[y - 1, idx]
            ptr[y, x] = idx
    seam = np.zeros(h, dtype=np.int32)
    cur = int(np.argmin(dp[-1]))
    seam[-1] = cur + lo
    for y in range(h - 2, -1, -1):
        cur = int(ptr[y + 1, cur])
        seam[y] = cur + lo
    return seam


def dp_seam_horizontal(err: np.ndarray, margin: int = 10) -> np.ndarray:
    """Minimum-cost horizontal seam strictly inside [margin, H-1-margin]."""
    return dp_seam_vertical(err.T, margin=margin)


def scan_straight_line_seams(im_path: Path, segment_len: int = 32, threshold: float = 1.50) -> Dict:
    """
    Straight-line seam detector:
    Computes localized row/col gradient ratio against +/-8px neighbor median baseline
    to catch subtle Seed-Tile Edge Horizon cuts that pass low global MAE!
    """
    arr = np.array(Image.open(im_path).convert("RGB"), dtype=np.float32)
    h, w = arr.shape[:2]

    row_grad = np.mean(np.abs(arr[1:, :, :] - arr[:-1, :, :]), axis=2)  # (H-1, W)
    col_grad = np.mean(np.abs(arr[:, 1:, :] - arr[:, :-1, :]), axis=2)  # (H, W-1)

    global_row = np.mean(row_grad, axis=1)
    global_col = np.mean(col_grad, axis=0)

    def local_ratio_1d(vals: np.ndarray, win: int = 8) -> np.ndarray:
        out = np.ones_like(vals)
        n = len(vals)
        for i in range(n):
            nb = np.concatenate([vals[max(0, i - win) : i], vals[i + 1 : min(n, i + win + 1)]])
            med = float(np.median(nb)) if len(nb) else 1.0
            out[i] = vals[i] / max(med, 1.5)
        return out

    g_row_ratio = local_ratio_1d(global_row)
    g_col_ratio = local_ratio_1d(global_col)

    flagged_segments = []
    # Check localized horizontal segments
    for y in range(4, h - 5):
        for x0 in range(0, w - segment_len + 1, segment_len // 2):
            seg = float(np.mean(row_grad[y, x0 : x0 + segment_len]))
            nb_rows = [row_grad[yy, x0 : x0 + segment_len] for yy in range(max(0, y - 6), min(h - 1, y + 7)) if yy != y]
            base = float(np.median([np.mean(r) for r in nb_rows]))
            ratio = seg / max(base, 2.0)
            if ratio >= threshold and seg >= 10.0:
                flagged_segments.append({
                    "axis": "horizontal",
                    "pos": int(y + 1),
                    "span": [int(x0), int(x0 + segment_len)],
                    "grad": round(seg, 2),
                    "ratio": round(ratio, 3),
                })

    # Check localized vertical segments
    for x in range(4, w - 5):
        for y0 in range(0, h - segment_len + 1, segment_len // 2):
            seg = float(np.mean(col_grad[y0 : y0 + segment_len, x]))
            nb_cols = [col_grad[y0 : y0 + segment_len, xx] for xx in range(max(0, x - 6), min(w - 1, x + 7)) if xx != x]
            base = float(np.median([np.mean(c) for c in nb_cols]))
            ratio = seg / max(base, 2.0)
            if ratio >= threshold and seg >= 10.0:
                flagged_segments.append({
                    "axis": "vertical",
                    "pos": int(x + 1),
                    "span": [int(y0), int(y0 + segment_len)],
                    "grad": round(seg, 2),
                    "ratio": round(ratio, 3),
                })

    flagged_segments.sort(key=lambda d: -d["ratio"])
    return {
        "image": str(im_path),
        "size": [w, h],
        "global_rows_gt_threshold": [
            {"y": int(i + 1), "ratio": round(float(g_row_ratio[i]), 3)}
            for i in range(len(g_row_ratio))
            if g_row_ratio[i] >= threshold
        ],
        "global_cols_gt_threshold": [
            {"x": int(i + 1), "ratio": round(float(g_col_ratio[i]), 3)}
            for i in range(len(g_col_ratio))
            if g_col_ratio[i] >= threshold
        ],
        "top_localized_segments": flagged_segments[:25],
    }


def load_plan(work: Path) -> Dict:
    f = work / "plan.json"
    if not f.is_file():
        raise UsageError(f"{work} has no plan.json (run init first)")
    return json.loads(f.read_text(encoding="utf-8"))


def find_tile(plan: Dict, name: str) -> Dict:
    tile = next((t for t in plan["tiles"] if t["name"] == name), None)
    if not tile:
        raise UsageError(f"unknown tile {name!r}; plan has {', '.join(t['name'] for t in plan['tiles'])}")
    return tile


def pure_black_count(arr: np.ndarray) -> int:
    return int(np.sum((arr[:, :, 0] == 0) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 0)))


def cmd_init(args: argparse.Namespace) -> int:
    out_dir = Path(args.out).resolve()
    with work_lock(out_dir):
        guide_im = Image.open(args.guide).convert("RGB")
        w, h = guide_im.size
        hard_mask = np.array(Image.open(args.hard_mask).convert("L")) if args.hard_mask else None
        if hard_mask is not None and hard_mask.shape != (h, w):
            raise UsageError(f"hard mask is {hard_mask.shape[1]}x{hard_mask.shape[0]}, guide is {w}x{h}")
        base_im = make_double_key_guide(guide_im, hard_mask, blur_radius=args.blur) if args.double_key else guide_im
        base_im.save(out_dir / "base_guide.png")
        Image.new("RGB", (w, h), (0, 0, 0)).save(out_dir / "working_canvas.png")
        Image.new("L", (w, h), 0).save(out_dir / "locked_mask.png")
        plan = {
            "version": "5.2",
            "canvas_size": [w, h],
            "double_key": bool(args.double_key),
            "erode_margin_px": int(args.erode_margin),
            "tiles": build_tile_plan(w, h),
        }
        (out_dir / "plan.json").write_text(json.dumps(plan, indent=2), encoding="utf-8")
    print(f"[INIT] {out_dir} ({w}x{h}, {len(plan['tiles'])} tiles, erode_margin={args.erode_margin}px)")
    return 0


def cmd_guide(args: argparse.Namespace) -> int:
    out_dir = Path(args.work).resolve()
    with work_lock(out_dir):
        plan = load_plan(out_dir)
        tile = find_tile(plan, args.tile)
        base = np.array(Image.open(out_dir / "base_guide.png").convert("RGB"))
        canvas = np.array(Image.open(out_dir / "working_canvas.png").convert("RGB"))
        locked = np.array(Image.open(out_dir / "locked_mask.png").convert("L")) > 127
        ox, oy = tile["ox"], tile["oy"]
        # Eroded-margin rule: shrink the locked area before baking it into the next guide,
        # so a prior tile's frame-edge cutoff is never frozen into its neighbour.
        erode_px = args.erode_margin if args.erode_margin is not None else plan.get("erode_margin_px", 12)
        eff_locked = locked.copy()
        if erode_px > 0 and np.any(locked):
            k = erode_px * 2 + 1
            eff_locked = np.array(
                Image.fromarray((locked.astype(np.uint8) * 255), "L").filter(ImageFilter.MinFilter(size=k))
            ) > 127
        g_crop = base[oy : oy + TILE_H, ox : ox + TILE_W].copy()
        c_crop = canvas[oy : oy + TILE_H, ox : ox + TILE_W]
        m_crop = eff_locked[oy : oy + TILE_H, ox : ox + TILE_W]
        g_crop[m_crop] = c_crop[m_crop]
        tdir = out_dir / tile["name"]
        tdir.mkdir(parents=True, exist_ok=True)
        im256 = Image.fromarray(g_crop, "RGB")
        im256.save(tdir / "guide_256x144.png")
        im256.resize((SCALE_W, SCALE_H), Image.Resampling.NEAREST).save(tdir / "guide_1344x756.png")
    cov = 100.0 * float(m_crop.mean())
    print(f"[GUIDE] {tile['name']} @ ({ox},{oy}) -> {tdir / 'guide_1344x756.png'} (locked_anchor={cov:.1f}%, erode={erode_px}px)")
    return 0


def cmd_commit(args: argparse.Namespace) -> int:
    out_dir = Path(args.work).resolve()
    with work_lock(out_dir):
        plan = load_plan(out_dir)
        tile = find_tile(plan, args.tile)
        tdir = out_dir / tile["name"]
        tdir.mkdir(parents=True, exist_ok=True)
        ext, phase_mad = extract_tile_256x144(Path(args.raw), method=args.extract)
        ext_arr = np.array(ext)
        canvas = np.array(Image.open(out_dir / "working_canvas.png").convert("RGB"))
        locked = np.array(Image.open(out_dir / "locked_mask.png").convert("L")) > 127
        ox, oy = tile["ox"], tile["oy"]
        anchored = bool(np.any(locked[oy : oy + TILE_H, ox : ox + TILE_W]))
        if anchored:
            dx, dy, mae = find_best_shift(ext_arr, canvas, locked, ox, oy, max_shift=args.max_shift)
        else:
            dx, dy = find_guide_shift(ext_arr, np.array(Image.open(out_dir / "base_guide.png").convert("RGB")), ox, oy, args.max_shift)
            mae = 0.0
        aligned = apply_shift_edge_pad(ext_arr, dx, dy)
        pb = pure_black_count(aligned)
        Image.fromarray(ext_arr, "RGB").save(tdir / "extracted_256x144.png")
        Image.fromarray(aligned, "RGB").save(tdir / "aligned_256x144.png")

        fails = []
        if (dx, dy) != (0, 0):
            fails.append(f"shift=({dx:+d},{dy:+d}) is not (+0,+0)")
        if mae >= args.max_overlap_mae:
            fails.append(f"overlap_MAE={mae:.2f} >= {args.max_overlap_mae}")
        if pb:
            fails.append(f"pure_black={pb} > 0")
        if phase_mad is not None and phase_mad >= args.max_mad:
            fails.append(f"intra_cell_MAD={phase_mad:.2f} >= {args.max_mad}")
        mad_str = f", intra_cell_MAD={phase_mad:.2f}" if phase_mad is not None else ""
        anchor = "overlap" if anchored else "guide"
        summary = f"shift=({dx:+d},{dy:+d})px vs {anchor}, overlap_MAE={mae:.2f}, pure_black={pb}{mad_str}"
        if fails and not args.force:
            print(f"FAIL: {tile['name']} not committed: {'; '.join(fails)} ({summary})", file=sys.stderr)
            return 1

        sub_lock = locked[oy : oy + TILE_H, ox : ox + TILE_W]
        sub_can = canvas[oy : oy + TILE_H, ox : ox + TILE_W]
        new_px = ~sub_lock
        sub_can[new_px] = aligned[new_px]
        canvas[oy : oy + TILE_H, ox : ox + TILE_W] = sub_can
        locked[oy : oy + TILE_H, ox : ox + TILE_W] = True
        Image.fromarray(canvas, "RGB").save(out_dir / "working_canvas.png")
        Image.fromarray((locked.astype(np.uint8) * 255), "L").save(out_dir / "locked_mask.png")

        tile.update(committed=True, shift=[int(dx), int(dy)], overlap_mae=round(mae, 3), pure_black_px=pb, extract=args.extract)
        if phase_mad is not None:
            tile["phase_mad"] = round(phase_mad, 3)
        if fails:
            tile["forced_gate_failures"] = fails
        (out_dir / "plan.json").write_text(json.dumps(plan, indent=2), encoding="utf-8")
        done_n = sum(1 for t in plan["tiles"] if t["committed"])
    print(f"[COMMIT] {tile['name']} ({done_n}/{len(plan['tiles'])}): {summary}{' FORCED' if fails else ''}")
    return 0


def cmd_restitch(args: argparse.Namespace) -> int:
    """Interior-constrained dynamic-programming seam restitch across all committed tiles."""
    out_dir = Path(args.work).resolve()
    with work_lock(out_dir):
        plan = load_plan(out_dir)
        w, h = plan["canvas_size"]
        margin = int(args.margin)
        grid: Dict[Tuple[int, int], Dict] = {}
        for t in plan["tiles"]:
            if t.get("committed"):
                grid[(t["row"], t["col"])] = t
        if not grid:
            raise UsageError("no committed tiles")
        missing = [t["name"] for t in plan["tiles"] if not t.get("committed")]
        rows = sorted({r for r, _ in grid})
        cols = sorted({c for _, c in grid})

        row_strips: Dict[int, Tuple[int, np.ndarray]] = {}
        v_maes = []
        for r in rows:
            row_tiles = [grid[(r, c)] for c in cols if (r, c) in grid]
            oy = row_tiles[0]["oy"]
            strip = np.zeros((TILE_H, w, 3), dtype=np.uint8)
            cur_right = 0
            for idx, t in enumerate(row_tiles):
                ox = t["ox"]
                arr = np.array(Image.open(out_dir / t["name"] / "aligned_256x144.png").convert("RGB"))
                if idx == 0:
                    strip[:, ox : ox + TILE_W] = arr
                else:
                    ov_w = cur_right - ox
                    if ov_w > 4:
                        err = np.mean(np.abs(strip[:, ox:cur_right].astype(np.float32) - arr[:, :ov_w].astype(np.float32)), axis=2)
                        seam = dp_seam_vertical(err, margin=min(margin, max(2, ov_w // 4)))
                        v_maes.append(round(float(np.mean([err[y, seam[y]] for y in range(TILE_H)])), 2))
                        for y in range(TILE_H):
                            s = seam[y]
                            strip[y, ox + s : ox + TILE_W] = arr[y, s:]
                    else:
                        strip[:, ox : ox + TILE_W] = arr
                cur_right = ox + TILE_W
            row_strips[r] = (oy, strip)

        final = np.zeros((h, w, 3), dtype=np.uint8)
        h_maes = []
        cur_bot = 0
        for idx, r in enumerate(sorted(row_strips)):
            oy, strip = row_strips[r]
            if idx == 0:
                final[oy : oy + TILE_H, :] = strip
            else:
                ov_h = cur_bot - oy
                if ov_h > 4:
                    err = np.mean(np.abs(final[oy:cur_bot, :].astype(np.float32) - strip[:ov_h, :].astype(np.float32)), axis=2)
                    seam = dp_seam_horizontal(err, margin=min(margin, max(2, ov_h // 4)))
                    h_maes.append(round(float(np.mean([err[seam[x], x] for x in range(w)])), 2))
                    for x in range(w):
                        s = seam[x]
                        final[oy + s : oy + TILE_H, x] = strip[s:, x]
                else:
                    final[oy : oy + TILE_H, :] = strip
            cur_bot = oy + TILE_H

    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(final, "RGB").save(out_path)
    max_mae = max(v_maes + h_maes) if (v_maes or h_maes) else 0.0
    print(f"[RESTITCH] {out_path} ({w}x{h}) | v_seams={v_maes} | h_seams={h_maes} | max_seam_mae={max_mae:.2f}")
    if missing:
        print(f"FAIL: uncommitted tiles leave black gaps: {', '.join(missing)}", file=sys.stderr)
        return 1
    return 0


def cmd_scan_seams(args: argparse.Namespace) -> int:
    res = scan_straight_line_seams(Path(args.image), segment_len=args.segment, threshold=args.threshold)
    print(json.dumps(res, indent=2))
    if args.out_json:
        Path(args.out_json).write_text(json.dumps(res, indent=2), encoding="utf-8")
    if res["global_rows_gt_threshold"]:
        print(f"FAIL: {len(res['global_rows_gt_threshold'])} global horizontal seam rows", file=sys.stderr)
        return 1
    return 0


def parse_roi(text: str) -> Tuple[int, int, int, int]:
    try:
        x0, y0, x1, y1 = [int(v) for v in text.split(",")]
    except ValueError:
        raise UsageError(f"ROI must be x0,y0,x1,y1, got {text!r}")
    if not (x0 < x1 and y0 < y1 and min(x0, y0) >= 0):
        raise UsageError(f"bad ROI {text!r}")
    return x0, y0, x1, y1


def cmd_bridge_guide(args: argparse.Namespace) -> int:
    """Seam-bridge guide: outer ring locked from the master, tile-local patch_roi baked from the base guide."""
    master = np.array(Image.open(args.master).convert("RGB"))
    base = np.array(Image.open(args.base_guide).convert("RGB"))
    ox, oy = args.ox, args.oy
    gx0, gy0, gx1, gy1 = parse_roi(args.patch_roi)
    if gx1 > TILE_W or gy1 > TILE_H or ox + TILE_W > master.shape[1] or oy + TILE_H > master.shape[0]:
        raise UsageError("patch_roi is tile-local (inside 256x144) and the tile must fit the master")
    crop = master[oy : oy + TILE_H, ox : ox + TILE_W].copy()
    crop[gy0:gy1, gx0:gx1] = base[oy : oy + TILE_H, ox : ox + TILE_W][gy0:gy1, gx0:gx1]
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    im256 = Image.fromarray(crop, "RGB")
    im256.save(out_dir / "guide_256x144.png")
    im256.resize((SCALE_W, SCALE_H), Image.Resampling.NEAREST).save(out_dir / "guide_1344x756.png")
    (out_dir / "bridge_meta.json").write_text(json.dumps({"ox": ox, "oy": oy, "patch_roi": [gx0, gy0, gx1, gy1]}, indent=2), encoding="utf-8")
    print(f"[BRIDGE-GUIDE] {out_dir / 'guide_1344x756.png'} | ox={ox}, oy={oy}, patch_roi={[gx0, gy0, gx1, gy1]}")
    return 0


def cmd_bridge_apply(args: argparse.Namespace) -> int:
    """Splice a generated seam bridge strictly inside its DP-cut interior band."""
    master = np.array(Image.open(args.master).convert("RGB"))
    meta = json.loads((Path(args.bridge_dir) / "bridge_meta.json").read_text(encoding="utf-8"))
    ox, oy = meta["ox"], meta["oy"]
    gx0, gy0, gx1, gy1 = meta["patch_roi"]
    cand_im, _ = extract_tile_256x144(Path(args.raw), method=args.extract)
    cand = np.array(cand_im)
    anchor_mask = np.ones((TILE_H, TILE_W), dtype=bool)
    anchor_mask[gy0:gy1, gx0:gx1] = False
    full_mask = np.zeros(master.shape[:2], dtype=bool)
    full_mask[oy : oy + TILE_H, ox : ox + TILE_W] = anchor_mask
    dx, dy, mae = find_best_shift(cand, master, full_mask, ox, oy, max_shift=8)
    if ((dx, dy) != (0, 0) or mae >= args.max_anchor_mae) and not args.force:
        print(f"FAIL: bridge not applied: shift=({dx:+d},{dy:+d})px, anchor_MAE={mae:.2f} (need (+0,+0) and < {args.max_anchor_mae})", file=sys.stderr)
        return 1
    aligned = apply_shift_edge_pad(cand, dx, dy)
    pad = int(args.dp_pad)
    rx0, ry0 = max(2, gx0 - pad), max(2, gy0 - pad)
    rx1, ry1 = min(TILE_W - 2, gx1 + pad), min(TILE_H - 2, gy1 + pad)
    err = np.mean(np.abs(aligned.astype(np.float32) - master[oy : oy + TILE_H, ox : ox + TILE_W].astype(np.float32)), axis=2)
    top_seam = ry0 + dp_seam_horizontal(err[ry0:gy0, rx0:rx1], margin=1) if gy0 > ry0 + 2 else np.full(rx1 - rx0, gy0)
    bot_seam = gy1 + dp_seam_horizontal(err[gy1:ry1, rx0:rx1], margin=1) if ry1 > gy1 + 2 else np.full(rx1 - rx0, gy1)
    out = master.copy()
    patched_px = 0
    for ix, x in enumerate(range(rx0, rx1)):
        y_top, y_bot = int(top_seam[ix]), int(bot_seam[ix])
        out[oy + y_top : oy + y_bot, ox + x] = aligned[y_top:y_bot, x]
        patched_px += max(0, y_bot - y_top)
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(out, "RGB").save(out_path)
    print(f"[BRIDGE-APPLY] {out_path} | shift=({dx:+d},{dy:+d})px | anchor_MAE={mae:.2f} | patched_px={patched_px}")
    return 0


def cmd_patch_guide(args: argparse.Namespace) -> int:
    """1:1 surgical patch guide: a square logical crop upscaled 5x nearest-neighbour."""
    master = np.array(Image.open(args.master).convert("RGB"))
    n = int(args.size)
    if args.x < 0 or args.y < 0 or args.x + n > master.shape[1] or args.y + n > master.shape[0]:
        raise UsageError(f"{n}x{n} window at ({args.x},{args.y}) does not fit the {master.shape[1]}x{master.shape[0]} master")
    crop = master[args.y : args.y + n, args.x : args.x + n]
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    im = Image.fromarray(crop, "RGB")
    im.save(out_dir / f"patch_{n}x{n}.png")
    im.resize((n * 5, n * 5), Image.Resampling.NEAREST).save(out_dir / f"guide_{n * 5}x{n * 5}.png")
    (out_dir / "patch_meta.json").write_text(json.dumps({"x": args.x, "y": args.y, "size": n}, indent=2), encoding="utf-8")
    print(f"[PATCH-GUIDE] {out_dir / f'guide_{n * 5}x{n * 5}.png'} | window=({args.x},{args.y},{n}x{n})")
    return 0


def cmd_patch_apply(args: argparse.Namespace) -> int:
    """Median-extract a 1:1 surgical patch, gate shift and outer MAE, splice changed ROI pixels only."""
    from asset_extractor_v2 import extract_virtual_grid

    master = np.array(Image.open(args.master).convert("RGB"))
    meta = json.loads((Path(args.patch_dir) / "patch_meta.json").read_text(encoding="utf-8"))
    px, py, n = meta["x"], meta["y"], meta["size"]
    x0, y0, x1, y1 = parse_roi(args.roi)
    if x1 > n or y1 > n:
        raise UsageError(f"ROI is patch-local and must fit inside {n}x{n}")
    raw = np.array(Image.open(args.raw).convert("RGB"))
    cand, mad = extract_virtual_grid(raw, n, n)
    outer = np.zeros(master.shape[:2], dtype=bool)
    outer[py : py + n, px : px + n] = True
    outer[py + y0 : py + y1, px + x0 : px + x1] = False
    dx, dy, _ = find_best_shift(cand, master, outer, px, py, max_shift=3)
    aligned = apply_shift_edge_pad(cand, dx, dy)
    win = master[py : py + n, px : px + n].astype(np.int32)
    ring = outer[py : py + n, px : px + n]
    outer_mae = float(np.abs(aligned.astype(np.int32)[ring] - win[ring]).mean())
    summary = f"shift=({dx:+d},{dy:+d})px, outer_MAE={outer_mae:.2f}, intra_cell_MAD={mad:.2f}"
    if ((dx, dy) != (0, 0) or outer_mae >= args.max_outer_mae) and not args.force:
        print(f"FAIL: patch not applied: {summary} (need (+0,+0) and outer_MAE < {args.max_outer_mae})", file=sys.stderr)
        return 1
    diff = np.abs(aligned.astype(np.int32) - win).max(axis=2) > args.thresh
    roi = np.zeros((n, n), dtype=bool)
    roi[y0:y1, x0:x1] = True
    hit = diff & roi
    grown = hit.copy()
    for oy_, ox_ in ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)):
        grown |= np.roll(np.roll(hit, oy_, axis=0), ox_, axis=1)
    grown &= roi
    out = master.copy()
    sub = out[py : py + n, px : px + n]
    sub[grown] = aligned[grown]
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(out, "RGB").save(out_path)
    print(f"[PATCH-APPLY] {out_path} | {summary} | patched_px={int(grown.sum())}")
    return 0


def cmd_lock_master(args: argparse.Namespace) -> int:
    p = Path(args.master).resolve()
    digest = sha256_file(p)
    if args.chmod_readonly:
        os.chmod(p, stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)
    meta = {"file": p.name, "sha256": digest, "readonly": bool(args.chmod_readonly)}
    Path(args.out_json).write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[LOCK-MASTER] {p.name} SHA-256={digest} (readonly={args.chmod_readonly})")
    return 0


def cmd_verify_layers(args: argparse.Namespace) -> int:
    """Mode C gate: binary-alpha layers over the read-only master must rebuild the working master exactly."""
    master = np.array(Image.open(args.master).convert("RGB"))
    working = np.array(Image.open(args.working).convert("RGB"))
    if master.shape != working.shape:
        raise UsageError("master and working master differ in size")
    mpath = Path(args.manifest)
    layers = json.loads(mpath.read_text(encoding="utf-8"))
    out = master.copy()
    fails = []
    non_binary = 0
    for lay in layers:
        im = np.array(Image.open(mpath.parent / lay["file"]).convert("RGBA"))
        x, y = int(lay["x"]), int(lay["y"])
        h, w = im.shape[:2]
        if x < 0 or y < 0 or x + w > out.shape[1] or y + h > out.shape[0]:
            fails.append(f"{lay['file']} at ({x},{y}) leaves the canvas")
            continue
        a = im[:, :, 3]
        non_binary += int(np.sum((a > 0) & (a < 255)))
        m = a == 255
        out[y : y + h, x : x + w][m] = im[:, :, :3][m]
    mae = float(np.abs(out.astype(np.int32) - working.astype(np.int32)).mean())
    uncovered = int(np.any(out != working, axis=2).sum())
    if args.sha_json:
        exp = json.loads(Path(args.sha_json).read_text(encoding="utf-8")).get("sha256")
        if sha256_file(Path(args.master)) != exp:
            fails.append("read-only master SHA-256 changed")
    if non_binary:
        fails.append(f"non_binary_alpha={non_binary}")
    if uncovered:
        fails.append(f"reconstruction MAE={mae:.6f}, {uncovered} px differ")
    print(json.dumps({"layers": len(layers), "mae": round(mae, 6), "differing_px": uncovered, "non_binary_alpha": non_binary, "pass": not fails}, indent=2))
    for f in fails:
        print(f"FAIL: {f}", file=sys.stderr)
    return 1 if fails else 0


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Domino tile engine for 2:1 isometric pixel scenes")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("init", help="Create a work dir from a logical 2:1 colour guide")
    p.add_argument("--guide", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--hard-mask", default=None, help="Binary mask keeping hard structures sharp under --double-key")
    p.add_argument("--double-key", action="store_true", help="Blur organic zones, keep hard-mask zones sharp")
    p.add_argument("--blur", type=float, default=2.2)
    p.add_argument("--erode-margin", type=int, default=12)

    p = sub.add_parser("guide", help="Build the 5.25x nearest-neighbour guide for a tile")
    p.add_argument("--work", required=True)
    p.add_argument("--tile", required=True)
    p.add_argument("--erode-margin", type=int, default=None)

    p = sub.add_parser("commit", help="Extract, align, gate and commit a generated 16:9 tile")
    p.add_argument("--work", required=True)
    p.add_argument("--tile", required=True)
    p.add_argument("--raw", required=True)
    p.add_argument("--max-shift", type=int, default=3)
    p.add_argument("--max-overlap-mae", type=float, default=12.0)
    p.add_argument("--max-mad", type=float, default=1.5, help="Intra-cell MAD gate (median extraction only)")
    p.add_argument("--extract", choices=["box", "median"], default="box", help="median suits JPEG outputs")
    p.add_argument("--force", action="store_true", help="Commit even when a gate fails (recorded in plan.json)")

    p = sub.add_parser("restitch", help="DP seam restitch of all committed tiles")
    p.add_argument("--work", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--margin", type=int, default=12)

    p = sub.add_parser("scan-seams", help="Localised straight-line seam scanner")
    p.add_argument("--image", required=True)
    p.add_argument("--segment", type=int, default=32)
    p.add_argument("--threshold", type=float, default=1.50)
    p.add_argument("--out-json", default=None)

    p = sub.add_parser("bridge-guide", help="Seam-bridge guide straddling a seam")
    p.add_argument("--master", required=True)
    p.add_argument("--base-guide", required=True)
    p.add_argument("--ox", type=int, required=True)
    p.add_argument("--oy", type=int, required=True)
    p.add_argument("--patch-roi", required=True, help="x0,y0,x1,y1 tile-local inside 256x144")
    p.add_argument("--out-dir", required=True)

    p = sub.add_parser("bridge-apply", help="Splice a generated seam bridge into the master")
    p.add_argument("--master", required=True)
    p.add_argument("--bridge-dir", required=True)
    p.add_argument("--raw", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--dp-pad", type=int, default=8)
    p.add_argument("--max-anchor-mae", type=float, default=2.5)
    p.add_argument("--extract", choices=["box", "median"], default="box")
    p.add_argument("--force", action="store_true")

    p = sub.add_parser("patch-guide", help="1:1 surgical patch guide (size x size -> 5x)")
    p.add_argument("--master", required=True)
    p.add_argument("--x", type=int, required=True)
    p.add_argument("--y", type=int, required=True)
    p.add_argument("--size", type=int, default=200)
    p.add_argument("--out-dir", required=True)

    p = sub.add_parser("patch-apply", help="Gate and splice a generated 1:1 surgical patch")
    p.add_argument("--master", required=True)
    p.add_argument("--patch-dir", required=True)
    p.add_argument("--raw", required=True)
    p.add_argument("--roi", required=True, help="x0,y0,x1,y1 patch-local")
    p.add_argument("--out", required=True)
    p.add_argument("--thresh", type=int, default=14)
    p.add_argument("--max-outer-mae", type=float, default=2.0)
    p.add_argument("--force", action="store_true")

    p = sub.add_parser("lock-master", help="Record SHA-256 and optionally make the master read-only")
    p.add_argument("--master", required=True)
    p.add_argument("--out-json", required=True)
    p.add_argument("--chmod-readonly", action="store_true")

    p = sub.add_parser("verify-layers", help="Rebuild the working master from binary-alpha layers, MAE must be 0")
    p.add_argument("--master", required=True)
    p.add_argument("--working", required=True)
    p.add_argument("--manifest", required=True)
    p.add_argument("--sha-json", default=None)

    args = ap.parse_args(argv)
    cmds = {
        "init": cmd_init, "guide": cmd_guide, "commit": cmd_commit, "restitch": cmd_restitch,
        "scan-seams": cmd_scan_seams, "bridge-guide": cmd_bridge_guide, "bridge-apply": cmd_bridge_apply,
        "patch-guide": cmd_patch_guide, "patch-apply": cmd_patch_apply, "lock-master": cmd_lock_master,
        "verify-layers": cmd_verify_layers,
    }
    try:
        return cmds[args.cmd](args)
    except (UsageError, FileNotFoundError, KeyError, json.JSONDecodeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
