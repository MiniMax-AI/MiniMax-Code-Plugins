# Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-character-craft at 519beae, tools/assemble_sheet.py. Licence notice: NOTICE.md in this skill's folder.
"""
One-Click Game-Engine Sprite Sheet Assembler & Auto-Mirroring QC Tool (CC0)
===========================================================================
Stitches extracted 4-frame NB3 strips (h0 = F1..F4, h1 = F5..F8) for canonical
directions into a complete game-ready sprite sheet (Godot 4 / Unity / Phaser / RPG Maker),
with automatic horizontal mirroring to save 40% generation cost:

  - iso8     (8 dirs x 8 frames):
      Input canonical dirs : S, SE, E, NE, N  (5 dirs x 2 halves = 10 NB3 calls)
      Auto-mirrored dirs   : NW <- flip(NE), W <- flip(E), SW <- flip(SE)
      Output row order     : 0:S, 1:SE, 2:E, 3:NE, 4:N, 5:NW, 6:W, 7:SW

  - topdown4 (4 dirs x 8 frames):
      Input canonical dirs : S, E, N          (3 dirs x 2 halves = 6 NB3 calls)
      Auto-mirrored dirs   : W <- flip(E)
      Output row order     : 0:S, 1:E, 2:N, 3:W

  - action2  (2 dirs x 4 frames):
      Input canonical dirs : SE               (1 dir x 1 call)
      Auto-mirrored dirs   : SW <- flip(SE)
      Output row order     : 0:SE, 1:SW

  - action4  (4 dirs x 4 frames):
      Input canonical dirs : SE, NE           (2 dirs x 1 call = 2 calls)
      Auto-mirrored dirs   : SW <- flip(SE), NW <- flip(NE)
      Output row order     : 0:SE, 1:SW, 2:NE, 3:NW

Usage examples:
  # Assemble a 4-direction Top-Down walk sheet (reads {prefix}_{DIR}_{h0|h1}.png):
  uv run --with pillow --with numpy python3 tools/assemble_sheet.py \\
    --perspective topdown4 \\
    --archetype studio_64 \\
    --input-dir samples/topdown4 \\
    --prefix cn_wuxia_studio_64 \\
    --output out/cn_wuxia_walk_4dir.png \\
    --emit-meta

  # Assemble an 8-direction Isometric walk sheet:
  uv run --with pillow --with numpy python3 tools/assemble_sheet.py \\
    --perspective iso8 \\
    --archetype studio_64 \\
    --input-dir ./strips \\
    --prefix hero_walk \\
    --output ./out/hero_walk_8dir.png \\
    --emit-meta
"""

import os
import sys
import json
import argparse
try:
    import numpy as np
    from PIL import Image
except ImportError:
    sys.stderr.write("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/assemble_sheet.py ...\n")
    sys.exit(2)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from stabilize_strip import measure_strip_qc, find_core_dx, shift_frame, auto_detect_neck_y, ARCH_HEAD_RATIO

ARCH_CELL = {
    "chibi_32": 32,
    "cozy_48": 48,
    "studio_64": 64,
    "heroic_128": 128,
    "side_chibi_64": 64,
    "quad_pet_64": 64,
    "action_64": 64,
}

PERSPECTIVE_SPECS = {
    "iso8": {
        "frames": 8,
        "halves": ("h0", "h1"),
        "rows": [
            ("S",  "S",  False),
            ("SE", "SE", False),
            ("E",  "E",  False),
            ("NE", "NE", False),
            ("N",  "N",  False),
            ("NW", "NE", True),
            ("W",  "E",  True),
            ("SW", "SE", True),
        ],
    },
    "quad_iso8": {
        "frames": 8,
        "halves": ("h0", "h1"),
        "recommendedFps": 8.7,
        "frameDurationMs": 115,
        "rows": [
            ("S",  "S",  False),
            ("SE", "SE", False),
            ("E",  "E",  False),
            ("NE", "NE", False),
            ("N",  "N",  False),
            ("NW", "NE", True),
            ("W",  "E",  True),
            ("SW", "SE", True),
        ],
    },
    "topdown4": {
        "frames": 8,
        "halves": ("h0", "h1"),
        "rows": [
            ("S", "S", False),
            ("E", "E", False),
            ("N", "N", False),
            ("W", "E", True),
        ],
    },
    "side2": {
        "frames": 4,
        "halves": (None,),
        "recommendedFps": 5.55,
        "frameDurationMs": 180,
        "rows": [
            ("R", "R", False),
            ("L", "R", True),
        ],
    },
    "action2": {
        "frames": 4,
        "halves": (None,),
        "rows": [
            ("SE", "SE", False),
            ("SW", "SE", True),
        ],
    },
    "action4": {
        "frames": 4,
        "halves": (None,),
        "rows": [
            ("SE", "SE", False),
            ("SW", "SE", True),
            ("NE", "NE", False),
            ("NW", "NE", True),
        ],
    },
}


def flip_strip_cells_h(strip_im, cell):
    """Horizontally mirrors each cell in place (preserves frame order F1..FN)."""
    n_frames = strip_im.width // cell
    out = Image.new("RGBA", strip_im.size, (0, 0, 0, 0))
    for i in range(n_frames):
        fr = strip_im.crop((i * cell, 0, (i + 1) * cell, cell))
        out.paste(fr.transpose(Image.FLIP_LEFT_RIGHT), (i * cell, 0))
    return out


def resolve_strip_path(input_dir, prefix, dir_code, half, pattern=None):
    """Finds matching strip PNG using custom pattern or standard naming conventions."""
    if pattern:
        rel = pattern.format(prefix=prefix, dir=dir_code, half=half or "")
        return rel if os.path.isabs(rel) else os.path.join(input_dir, rel)

    candidates = []
    if half:
        if prefix:
            candidates.extend([
                f"{prefix}_{dir_code}_{half}.png",
                f"{prefix}_{dir_code.lower()}_{half}.png",
                f"{prefix}-{dir_code}-{half}.png",
            ])
        candidates.extend([
            f"{dir_code}_{half}.png",
            f"{dir_code.lower()}_{half}.png",
        ])
    else:
        if prefix:
            candidates.extend([
                f"{prefix}_{dir_code}.png",
                f"{prefix}_{dir_code.lower()}.png",
                f"{prefix}.png" if dir_code == "SE" else f"{prefix}_{dir_code}.png",
            ])
        candidates.extend([
            f"{dir_code}.png",
            f"{dir_code.lower()}.png",
        ])

    for name in candidates:
        p = os.path.join(input_dir, name)
        if os.path.exists(p):
            return p
    return os.path.join(input_dir, candidates[0])


def stabilize_row_image(row_im, cell, lock_head=False, head_ratio=None, neck_y_override=None):
    """Runs ground-safe whole-body alignment and optional rigid head+hat lock on a single direction row."""
    if head_ratio is None:
        head_ratio = 0.50 if archetype == "side_chibi_64" else ARCH_HEAD_RATIO.get(cell, 0.40)
    arr = np.array(row_im.convert("RGBA"))
    n = arr.shape[1] // cell
    if n < 2:
        return row_im
    frames = [arr[:, i * cell:(i + 1) * cell].copy() for i in range(n)]
    y0s, hs = [], []
    for fr in frames:
        ys = np.where(fr[..., 3] > 0)[0]
        if len(ys):
            y0s.append(int(ys.min()))
            hs.append(int(ys.max() - ys.min() + 1))
        else:
            y0s.append(0)
            hs.append(0)
    if hs[0] == 0:
        return row_im

    ref = frames[0]
    y0_ref, h_ref = y0s[0], hs[0]
    aligned = [ref.copy()]
    for i in range(1, n):
        dx = find_core_dx(ref, frames[i], y0_ref, y0s[i], h_ref, max_shift=2)
        aligned.append(shift_frame(frames[i], dx, 0))

    # Preserve true ground-planted foot y1 (never force symmetric head-top shifts that lift feet!)
    bobs = [y0s[i] - y0_ref for i in range(n)]

    if lock_head:
        neck_y = neck_y_override if neck_y_override is not None else auto_detect_neck_y(
            aligned, [y0_ref + b for b in bobs], h_ref, default_ratio=head_ratio
        )
        head_tmpl = np.zeros_like(ref)
        head_tmpl[:neck_y + 1, :] = aligned[0][:neck_y + 1, :]
        for i in range(1, n):
            bob = bobs[i]
            cur = aligned[i].copy()
            clear_end = max(0, min(cell, neck_y + bob))
            cur[:clear_end, :] = (0, 0, 0, 0)
            shifted_head = shift_frame(head_tmpl, 0, bob)
            hm = shifted_head[..., 3] > 0
            cur[hm] = shifted_head[hm]
            aligned[i] = cur

    return Image.fromarray(np.concatenate(aligned, axis=1), "RGBA")


def qc_row(row_im, cell, dir_code, head_ratio=None):
    """Honest pixel-level stability & gait physics audit (foot planting, bob, neck shear & pixel boiling!)."""
    arr = np.array(row_im.convert("RGBA"))
    m = measure_strip_qc(arr, cell, neck_rel=head_ratio)
    m["dir"] = dir_code
    m["headCxWobblePx"] = m["torsoCxWobblePx"]
    return m


def assemble_sheet(perspective, archetype, input_dir, prefix, output_path, pattern=None, emit_meta=False, stabilize=False, lock_head=False, head_ratio=None, neck_y=None):
    spec = PERSPECTIVE_SPECS[perspective]
    cell = ARCH_CELL[archetype]
    if head_ratio is None:
        head_ratio = 0.50 if archetype == "side_chibi_64" else ARCH_HEAD_RATIO.get(cell, 0.40)
    n_frames = spec["frames"]
    n_rows = len(spec["rows"])

    # Load canonical rows (auto-supports BOTH single-shot 2x4 8-frame strips AND legacy h0+h1 4-frame strips!)
    canonical_rows = {}
    needed_sources = []
    for _, src_dir, _ in spec["rows"]:
        if src_dir not in needed_sources:
            needed_sources.append(src_dir)

    missing = []
    for src_dir in needed_sources:
        row_im = Image.new("RGBA", (cell * n_frames, cell), (0, 0, 0, 0))
        if spec["halves"] == ("h0", "h1"):
            # First check if a single-shot 8-frame strip (from 2x4 card!) exists
            p_full_2x4 = resolve_strip_path(input_dir, prefix, src_dir, "2x4", pattern) if not pattern else None
            p_full_plain = resolve_strip_path(input_dir, prefix, src_dir, None, pattern) if not pattern else None
            full_hit = None
            for cand in (p_full_2x4, p_full_plain):
                if cand and os.path.exists(cand):
                    with Image.open(cand) as tmp:
                        if tmp.size == (cell * 8, cell):
                            full_hit = cand
                            break
            if full_hit:
                im_full = Image.open(full_hit).convert("RGBA")
                row_im.paste(im_full, (0, 0))
            else:
                p0 = resolve_strip_path(input_dir, prefix, src_dir, "h0", pattern)
                p1 = resolve_strip_path(input_dir, prefix, src_dir, "h1", pattern)
                if not os.path.exists(p0):
                    missing.append(p0)
                    continue
                if not os.path.exists(p1):
                    missing.append(p1)
                    continue
                im0 = Image.open(p0).convert("RGBA")
                im1 = Image.open(p1).convert("RGBA")
                expected = (cell * 4, cell)
                if im0.size != expected:
                    raise ValueError(f"Expected {expected} for {p0}, got {im0.size}")
                if im1.size != expected:
                    raise ValueError(f"Expected {expected} for {p1}, got {im1.size}")
                row_im.paste(im0, (0, 0))
                row_im.paste(im1, (cell * 4, 0))
        else:
            p0 = resolve_strip_path(input_dir, prefix, src_dir, None, pattern)
            if not os.path.exists(p0):
                missing.append(p0)
                continue
            im0 = Image.open(p0).convert("RGBA")
            expected = (cell * 4, cell)
            if im0.size != expected:
                raise ValueError(f"Expected {expected} for {p0}, got {im0.size}")
            row_im.paste(im0, (0, 0))
        if stabilize or lock_head:
            row_im = stabilize_row_image(row_im, cell, lock_head=lock_head, head_ratio=head_ratio, neck_y_override=neck_y)
        canonical_rows[src_dir] = row_im

    if missing:
        raise FileNotFoundError("Missing canonical strip(s):\n  " + "\n  ".join(missing))

    sheet = Image.new("RGBA", (cell * n_frames, cell * n_rows), (0, 0, 0, 0))
    row_reports = []
    for r_idx, (dir_code, src_dir, do_flip) in enumerate(spec["rows"]):
        row_im = canonical_rows[src_dir]
        if do_flip:
            row_im = flip_strip_cells_h(row_im, cell)
        sheet.paste(row_im, (0, r_idx * cell))
        row_reports.append(qc_row(row_im, cell, dir_code, head_ratio=head_ratio))

    out_dir = os.path.dirname(os.path.abspath(output_path))
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    sheet.save(output_path)

    total_clips = sum(r["clipFrames"] for r in row_reports)
    total_empty = sum(r["emptyFrames"] for r in row_reports)
    max_wobble = max((r["torsoCxWobblePx"] for r in row_reports), default=0.0)
    max_hat_wobble = max((r["hatTipWobblePx"] for r in row_reports), default=0.0)
    max_boil = max((r["headPixelBoilPct"] for r in row_reports), default=0.0)
    max_neck_shear = max((r["neckShearSpanPx"] for r in row_reports), default=0.0)
    max_bob = max((r["bobSpanPx"] for r in row_reports), default=0)
    floating_rows = [r["dir"] for r in row_reports if r.get("floatingFootAlert")]
    if archetype == "quad_pet_64":
        # Quadrupeds use 4-beat alternating paws & horizontal silhouettes — do not flag bipedal heel-strike heuristics
        floating_rows = []
        passed = (total_clips == 0 and total_empty == 0)
    else:
        passed = (total_clips == 0 and total_empty == 0 and max_wobble <= 2.0 and len(floating_rows) == 0)
    hints = []
    if floating_rows:
        hints.append(f"FLOATING_FOOT alert on {floating_rows}: heel strike moved UP instead of DOWN. Avoid --sym-bob or use 1-shot 2x4 ref2 cards.")
    if lock_head and cell >= 64:
        hints.append("Note: --lock-head on studio_64/heroic_128 can create a rigid 'chicken-head' feel; prefer natural 1-shot 2x4 extraction without --lock-head.")
    elif not lock_head and cell <= 48 and (max_hat_wobble >= 1.0 or max_boil >= 14.0):
        hints.append("Oversized hat/head pixel boiling on 32x32/48x48 detected; optional --lock-head can stabilize tall hats.")
    hint = " | ".join(hints) if hints else None

    report = {
        "output": output_path,
        "perspective": perspective,
        "archetype": archetype,
        "cellSize": [cell, cell],
        "sheetSize": [sheet.width, sheet.height],
        "cols": n_frames,
        "rows": [r[0] for r in spec["rows"]],
        "recommendedFps": spec.get("recommendedFps", 10.0),
        "frameDurationMs": spec.get("frameDurationMs", 100),
        "canonicalDirsUsed": needed_sources,
        "autoMirroredDirs": [r[0] for r in spec["rows"] if r[2]],
        "stabilized": bool(stabilize or lock_head),
        "lockHead": bool(lock_head),
        "qc": {
            "pass": passed,
            "totalClipFrames": total_clips,
            "totalEmptyFrames": total_empty,
            "floatingFootRows": floating_rows,
            "maxBobSpanPx": max_bob,
            "maxNeckShearPx": max_neck_shear,
            "maxHeadCxWobblePx": max_wobble,
            "maxHatTipWobblePx": max_hat_wobble,
            "maxHeadPixelBoilPct": max_boil,
            "hint": hint,
            "perRow": row_reports,
        },
    }

    if emit_meta:
        meta_path = os.path.splitext(output_path)[0] + ".meta.json"
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False)
        report["metaFile"] = meta_path

    return report


def main():
    ap = argparse.ArgumentParser(
        description="Assemble NB3 extracted strips into a mirrored game-ready sprite sheet with QC."
    )
    ap.add_argument("--perspective", required=True, choices=list(PERSPECTIVE_SPECS.keys()))
    ap.add_argument("--archetype", required=True, choices=list(ARCH_CELL.keys()))
    ap.add_argument("--input-dir", required=True, help="Directory containing extracted 4-frame strip PNGs")
    ap.add_argument("--prefix", default="", help="Filename prefix (e.g. cn_wuxia_studio_64)")
    ap.add_argument("--pattern", default=None, help="Optional custom format string with {prefix}, {dir}, {half}")
    ap.add_argument("--output", required=True, help="Output assembled sprite sheet PNG path")
    ap.add_argument("--emit-meta", action="store_true", help="Also emit sidecar .meta.json for engine import")
    ap.add_argument("--stabilize", action="store_true", help="Run 2D core-band horizontal alignment & symmetric bob")
    ap.add_argument("--lock-head", action="store_true", help="Zero-Boil Rigid Head+Hat Lock (eliminates hat/face 1px jitter)")
    ap.add_argument("--head-ratio", type=float, default=None, help="Head+hat height fraction (auto-defaults by archetype: 0.52 for 48px, 0.36 for 64px)")
    ap.add_argument("--neck-y", type=int, default=None, help="Optional explicit chin/collar seam Y row")
    args = ap.parse_args()
    try:
        rep = _assemble(args)
    except (OSError, ValueError) as exc:
        sys.stderr.write(f"ERROR: {exc}\n")
        return 2
    print(json.dumps(rep, indent=2, ensure_ascii=False))
    if not rep["qc"]["pass"]:
        qc = rep["qc"]
        sys.stderr.write(f"FAIL: sheet QC failed: empty={qc['totalEmptyFrames']} clipped={qc['totalClipFrames']} "
                         f"floatingFootRows={qc['floatingFootRows']} maxHeadCxWobblePx={qc.get('maxHeadCxWobblePx')} {qc.get('hint') or ''}\n")
        return 1
    return 0


def _assemble(args):
    return assemble_sheet(
        perspective=args.perspective,
        archetype=args.archetype,
        input_dir=args.input_dir,
        prefix=args.prefix,
        output_path=args.output,
        pattern=args.pattern,
        emit_meta=args.emit_meta,
        stabilize=args.stabilize,
        lock_head=args.lock_head,
        head_ratio=args.head_ratio,
        neck_y=args.neck_y,
    )


if __name__ == "__main__":
    sys.exit(main())
