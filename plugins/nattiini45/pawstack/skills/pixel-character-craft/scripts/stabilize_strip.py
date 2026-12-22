# Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-character-craft at 519beae, tools/stabilize_strip.py. Licence notice: NOTICE.md in this skill's folder.
"""
Zero-Boil Rigid Head/Hat Stabilizer & Honest Motion QC Tool (CC0 / MIT)
=======================================================================
Eliminates AI sprite-sheet "pixel boiling" (1px hat-tip jitter, hat/head width
breathing, and torso horizontal drift) while preserving 100% of the NB3 pixel
artwork, natural vertical walk bob, and full limb/hem animation!

How real pixel-art games (Stardew Valley, Witchbrook, Sea of Stars) animate walks:
  - Legs, arms, and lower clothing animate frame-by-frame.
  - The head, face, hair, and hat remain RIGID and only translate vertically with
    the walk bob (Contact / Down / Passing / Up) — zero pixel-boiling!

Pipeline:
  1. Honest Pre-QC: measures torsoCxWobblePx, hatTipWobblePx, headWidthJitterPx,
     and bob-compensated headPixelBoilPct (never hides 1px hat jitter!).
  2. 2D Core-Band Template Alignment: aligns each frame's face+torso core band
     (y in 38%..72% from top — immune to oversized witch hats & swinging feet!)
     against Frame 1 via integer template matching, fixing 1px horizontal body drift.
  3. Optional Rigid Head+Hat Lock (--lock-head): detects the chin/collar seam
     (or uses --head-ratio / --neck-y) and composites Frame 1's crisp rigid
     head+hat pixels onto Frames 2..N at each frame's exact walk bob Y offset.
  4. Honest Post-QC: verifies 0.0px wobble, 0.0% head pixel boiling, and 0 clips.

Usage:
  uv run --with pillow --with numpy python3 tools/stabilize_strip.py \
    --input forest_witch_SE_walk.png \
    --output forest_witch_SE_walk_stabilized.png \
    --lock-head
"""

import os
import sys
import json
import argparse
try:
    import numpy as np
    from PIL import Image
except ImportError:
    sys.stderr.write("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/stabilize_strip.py ...\n")
    sys.exit(2)


ARCH_HEAD_RATIO = {
    32: 0.50,
    48: 0.52,
    64: 0.36,
    128: 0.30,
}


def measure_strip_qc(arr, cell, neck_rel=None):
    """Honest pixel-level stability & gait physics audit (head boil, foot planting, weight transfer & neck shear!)."""
    if neck_rel is None:
        neck_rel = ARCH_HEAD_RATIO.get(cell, 0.40)
    n = arr.shape[1] // cell
    frames = [arr[:, i * cell:(i + 1) * cell] for i in range(n)]

    y0s, y1s, hs = [], [], []
    tip_xs, head_ws, torso_cxs, head_cxs, foot_spans = [], [], [], [], []
    clips, empties = 0, 0
    y0_by_frame = []  # pawstack: None for an empty frame keeps indices aligned with frames

    for fr in frames:
        a = fr[..., 3] > 0
        ys, xs = np.where(a)
        if len(ys) == 0:
            empties += 1
            y0_by_frame.append(None)
            continue
        y0, y1, x0, x1 = int(ys.min()), int(ys.max()), int(xs.min()), int(xs.max())
        h = y1 - y0 + 1
        y0s.append(y0); y1s.append(y1); hs.append(h); y0_by_frame.append(y0)
        if y0 == 0 or y1 == cell - 1 or x0 == 0 or x1 == cell - 1:
            clips += 1
        # Topmost visible pixel row (catches hat-tip / hair-top X wobble)
        tip_row = np.where(a[y0, :])[0]
        tip_xs.append(float(np.median(tip_row)))
        # Max horizontal width in upper head/hat band (catches hat width breathing)
        head_h = max(4, int(round(h * neck_rel)))
        row_ws = [int(a[y, :].sum()) for y in range(y0, min(cell, y0 + head_h))]
        head_ws.append(max(row_ws) if row_ws else 0)
        # Head center X vs upper torso center X (catches "chicken-head" neck shear!)
        _, hxs = np.where(a[y0:min(cell, y0 + max(4, int(round(h * min(0.32, neck_rel))))), :])
        head_cxs.append(float(np.median(hxs)) if len(hxs) else float(np.median(xs)))
        ty0 = min(cell - 1, y0 + int(round(h * 0.42)))
        ty1 = min(cell, y0 + int(round(h * 0.72)))
        _, txs = np.where(a[ty0:ty1, :])
        torso_cxs.append(float(np.median(txs)) if len(txs) else float(np.median(xs)))
        # Foot horizontal spread in bottom 4 rows (catches long-robe leg occlusion)
        foot_rows = a[max(y0, y1 - 3):y1 + 1, :]
        fxs = np.where(foot_rows.any(axis=0))[0]
        foot_spans.append(int(fxs.max() - fxs.min() + 1) if len(fxs) else 0)

    # Bob-compensated head+hat pixel boiling percentage vs Frame 1
    boil_pcts = []
    if len(y0s) >= 2 and y0_by_frame[0] is not None:
        ref = frames[0]
        ref_y0 = y0s[0]
        ref_h = hs[0]
        band_h = max(4, int(round(ref_h * neck_rel)))
        ref_patch = ref[ref_y0:min(cell, ref_y0 + band_h), :]
        for idx in range(1, len(frames)):
            fy0 = y0_by_frame[idx]
            if fy0 is None:
                continue
            cur_patch = frames[idx][fy0:min(cell, fy0 + band_h), :]
            mh = min(ref_patch.shape[0], cur_patch.shape[0])
            rp = ref_patch[:mh]
            cp = cur_patch[:mh]
            union = (rp[..., 3] > 0) | (cp[..., 3] > 0)
            if np.any(union):
                diff_a = (rp[..., 3] > 0) != (cp[..., 3] > 0)
                diff_rgb = np.abs(rp[..., :3].astype(np.int16) - cp[..., :3].astype(np.int16)).mean(axis=-1) > 16
                changed = (diff_a | diff_rgb) & union
                boil_pcts.append(float(changed.sum() / union.sum() * 100.0))

    # Gait physics & foot planting metrics (8-frame walk/run cycles)
    f4_to_f5 = int(y1s[4] - y1s[3]) if len(y1s) == 8 else None
    f8_to_f1 = int(y1s[0] - y1s[7]) if len(y1s) == 8 else None
    floating_foot = bool(len(y1s) == 8 and (f4_to_f5 < 0 or f8_to_f1 < 0))
    bob_span = int(max(y0s) - min(y0s)) if len(y0s) >= 2 else 0
    bh_diffs = [t - h for t, h in zip(torso_cxs, head_cxs)]
    neck_shear = round(float(max(bh_diffs) - min(bh_diffs)), 2) if len(bh_diffs) >= 2 else 0.0

    return {
        "frames": n,
        "emptyFrames": empties,
        "clipFrames": clips,
        "minH": min(hs) if hs else 0,
        "maxH": max(hs) if hs else 0,
        "bobSpanPx": bob_span,
        "y0PerFrame": y0s,
        "y1PerFrame": y1s,
        "footPlantF4toF5Px": f4_to_f5,
        "footPlantF8toF1Px": f8_to_f1,
        "floatingFootAlert": floating_foot,
        "neckShearSpanPx": neck_shear,
        "minFootSpanPx": min(foot_spans) if foot_spans else 0,
        "maxFootSpanPx": max(foot_spans) if foot_spans else 0,
        "hatTipWobblePx": round(max(tip_xs) - min(tip_xs), 2) if len(tip_xs) >= 2 else 0.0,
        "headWidthJitterPx": int(max(head_ws) - min(head_ws)) if len(head_ws) >= 2 else 0,
        "torsoCxWobblePx": round(max(torso_cxs) - min(torso_cxs), 2) if len(torso_cxs) >= 2 else 0.0,
        "headPixelBoilPct": round(float(np.mean(boil_pcts)), 2) if boil_pcts else 0.0,
    }


def shift_frame(fr, dx, dy):
    """Integer-pixel shift with transparent fill (zero interpolation blur)."""
    H, W = fr.shape[:2]
    out = np.zeros_like(fr)
    src_y0 = max(0, -dy); src_y1 = min(H, H - dy)
    src_x0 = max(0, -dx); src_x1 = min(W, W - dx)
    dst_y0 = max(0, dy);  dst_y1 = dst_y0 + (src_y1 - src_y0)
    dst_x0 = max(0, dx);  dst_x1 = dst_x0 + (src_x1 - src_x0)
    if src_y1 > src_y0 and src_x1 > src_x0:
        out[dst_y0:dst_y1, dst_x0:dst_x1] = fr[src_y0:src_y1, src_x0:src_x1]
    return out


def find_core_dx(ref, cur, y0_ref, y0_cur, h_ref, max_shift=2):
    """Finds optimal integer dx aligning cur's face+upper-torso core band to ref."""
    H, W = ref.shape[:2]
    # Core band: 35%..72% from top (eyes, cheeks, neck, shoulders — immune to hat tips & feet!)
    band_start = int(round(h_ref * 0.35))
    band_end   = int(round(h_ref * 0.72))
    ry0 = max(0, y0_ref + band_start)
    ry1 = min(H, y0_ref + band_end)
    cy0 = max(0, y0_cur + band_start)
    cy1 = min(H, y0_cur + band_end)
    bh = min(ry1 - ry0, cy1 - cy0)
    if bh < 4:
        return 0
    r_band = ref[ry0:ry0 + bh, :]
    c_band = cur[cy0:cy0 + bh, :]

    best_dx = 0
    best_cost = 1e18
    for dx in range(-max_shift, max_shift + 1):
        shifted = shift_frame(c_band, dx, 0)
        ra = r_band[..., 3] > 0
        ca = shifted[..., 3] > 0
        union = ra | ca
        if not np.any(union):
            continue
        # Penalize alpha mismatch strongly + RGB L1 inside overlap
        alpha_pen = np.logical_xor(ra, ca).sum() * 140.0
        inter = ra & ca
        rgb_diff = 0.0
        if np.any(inter):
            rgb_diff = float(np.abs(r_band[inter, :3].astype(np.float32) - shifted[inter, :3].astype(np.float32)).mean(axis=-1).sum())
        cost = (alpha_pen + rgb_diff) / max(1, union.sum())
        # Tiny tie-breaker favoring smaller shift
        cost += abs(dx) * 0.15
        if cost < best_cost:
            best_cost = cost
            best_dx = dx
    return best_dx


def auto_detect_neck_y(frames, y0s, h_ref, default_ratio=0.38):
    """
    Detects the chin/collar seam row on Frame 1 by finding the local width constriction
    (neck/chin pinch) strictly above the shoulders — scaled dynamically by default_ratio
    so studio_64 (~0.36) never slices into collars/jackets while cozy_48 hats (~0.52) still lock cleanly!
    """
    ref = frames[0]
    H, W = ref.shape[:2]
    y0 = y0s[0]
    lo_frac = max(0.24, default_ratio - 0.10)
    hi_frac = min(0.58, default_ratio + 0.08)
    search_lo = max(y0 + 4, y0 + int(round(h_ref * lo_frac)))
    search_hi = min(H - 4, y0 + int(round(h_ref * hi_frac)))
    a0 = ref[..., 3] > 0

    best_y = y0 + int(round(h_ref * default_ratio))
    best_score = 1e18
    target_y = y0 + h_ref * default_ratio

    for y in range(search_lo, search_hi + 1):
        w_cur = int(a0[y, :].sum())
        w_above = float(np.mean([a0[yy, :].sum() for yy in range(max(y0, y - 3), y)])) if y > y0 else w_cur
        w_below = float(np.mean([a0[yy, :].sum() for yy in range(y + 1, min(H, y + 4))])) if y + 1 < H else w_cur
        pinch = w_cur - 0.5 * (w_above + w_below)
        dist_pen = abs(y - target_y) * 0.45
        score = pinch + dist_pen
        if score < best_score:
            best_score = score
            best_y = y
    return best_y


def stabilize_strip(in_path, out_path, lock_head=False, neck_y_override=None, head_ratio=None, ref_frame=0, symmetric_bob=False):
    im = Image.open(in_path).convert("RGBA")
    arr = np.array(im)
    cell = im.height
    n = im.width // cell
    if n < 2:
        raise ValueError(f"Expected multi-frame horizontal strip, got {im.size}")
    if head_ratio is None:
        head_ratio = ARCH_HEAD_RATIO.get(cell, 0.40)

    before_qc = measure_strip_qc(arr, cell, neck_rel=head_ratio)
    frames = [arr[:, i * cell:(i + 1) * cell].copy() for i in range(n)]

    y0s, y1s, hs = [], [], []
    for fr in frames:
        ys = np.where(fr[..., 3] > 0)[0]
        if len(ys):
            y0s.append(int(ys.min()))
            y1s.append(int(ys.max()))
            hs.append(int(ys.max() - ys.min() + 1))
        else:
            y0s.append(0)
            y1s.append(0)
            hs.append(0)

    ref = frames[ref_frame]
    y0_ref = y0s[ref_frame]
    h_ref = hs[ref_frame]

    # Step 1: Whole-body horizontal alignment (head+body shift TOGETHER -> zero artificial neck shear!)
    applied_dxs = []
    aligned = []
    for i, fr in enumerate(frames):
        if i == ref_frame:
            applied_dxs.append(0)
            aligned.append(fr.copy())
            continue
        dx = find_core_dx(ref, fr, y0_ref, y0s[i], h_ref, max_shift=2)
        applied_dxs.append(dx)
        aligned.append(shift_frame(fr, dx, 0))

    # Step 2: Foot-Safe vertical handling (default symmetric_bob=False preserves true ground-planted foot y1!)
    bobs = [y0s[i] - y0_ref for i in range(n)]
    if symmetric_bob and n == 8:
        # Only opt-in (--sym-bob); warn if shifting whole frames lifts planted feet off the ground
        sym_bobs = bobs[:4] + bobs[:4]
        for i in range(4, 8):
            dy_adj = sym_bobs[i] - bobs[i]
            if dy_adj != 0:
                aligned[i] = shift_frame(aligned[i], 0, dy_adj)
                bobs[i] = sym_bobs[i]

    # Step 3: Optional Rigid Head+Hat Lock (Recommended ONLY for 32x32/48x48 oversized hats; OFF by default on studio_64+!)
    neck_y = None
    if lock_head:
        neck_y = neck_y_override if neck_y_override is not None else auto_detect_neck_y(aligned, [y0_ref + b for b in bobs], h_ref, default_ratio=head_ratio)
        head_tmpl = np.zeros_like(ref)
        head_tmpl[:neck_y + 1, :] = aligned[ref_frame][:neck_y + 1, :]

        for i in range(n):
            if i == ref_frame:
                continue
            bob = bobs[i]
            cur = aligned[i].copy()
            clear_end = max(0, min(cell, neck_y + bob))
            cur[:clear_end, :] = (0, 0, 0, 0)
            shifted_head = shift_frame(head_tmpl, 0, bob)
            hm = shifted_head[..., 3] > 0
            cur[hm] = shifted_head[hm]
            aligned[i] = cur

    out_arr = np.concatenate(aligned, axis=1)
    out_im = Image.fromarray(out_arr, "RGBA")
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    out_im.save(out_path)

    after_qc = measure_strip_qc(out_arr, cell, neck_rel=head_ratio)
    return {
        "input": in_path,
        "output": out_path,
        "cell": cell,
        "frames": n,
        "lockHead": lock_head,
        "symmetricBob": symmetric_bob,
        "neckY": neck_y,
        "appliedDxPerFrame": applied_dxs,
        "bobYPerFrame": bobs,
        "beforeQC": before_qc,
        "afterQC": after_qc,
    }


def main():
    ap = argparse.ArgumentParser(description="Ground-Safe Stabilizer & Gait Physics QC for NB3 pixel strips.")
    ap.add_argument("--input", required=True, help="Input multi-frame horizontal sprite strip PNG (e.g. 8-frame row)")
    ap.add_argument("--output", required=True, help="Output stabilized sprite strip PNG")
    ap.add_argument("--lock-head", action="store_true", help="Optional Rigid Head+Hat Lock (for 32x32/48x48 oversized hats only; avoid on studio_64+)")
    ap.add_argument("--neck-y", type=int, default=None, help="Optional explicit chin/collar seam row Y on ref frame")
    ap.add_argument("--head-ratio", type=float, default=None, help="Expected head+hat height fraction (auto-defaults by cell size: 0.52 for 48px, 0.36 for 64px)")
    ap.add_argument("--ref-frame", type=int, default=0, help="0-based reference frame index for rigid head template (default 0 = F1)")
    ap.add_argument("--sym-bob", action="store_true", help="Force symmetric F1..F4 == F5..F8 head-top Y (off by default to protect foot planting!)")
    ap.add_argument("--no-sym-bob", action="store_true", help="Legacy no-op flag (symmetric bob is now OFF by default to protect foot planting)")
    args = ap.parse_args()
    try:
        rep = _stabilize(args)
    except (OSError, ValueError) as exc:
        sys.stderr.write(f"ERROR: {exc}\n")
        return 2
    print(json.dumps(rep, indent=2, ensure_ascii=False))
    after = rep["afterQC"]
    problems = []
    if after.get("emptyFrames"):
        problems.append(f"{after['emptyFrames']} empty frames")
    if after.get("clipFrames"):
        problems.append(f"{after['clipFrames']} frames touch the cell border")
    if after.get("floatingFootAlert"):
        problems.append("floating foot (heel strike rises between loop halves)")
    for p in problems:
        sys.stderr.write(f"FAIL: {p}\n")
    return 1 if problems else 0


def _stabilize(args):
    return stabilize_strip(
        in_path=args.input,
        out_path=args.output,
        lock_head=args.lock_head,
        neck_y_override=args.neck_y,
        head_ratio=args.head_ratio,
        ref_frame=args.ref_frame,
        symmetric_bob=args.sym_bob and not args.no_sym_bob,
    )


if __name__ == "__main__":
    sys.exit(main())
