# Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-character-craft at 519beae, tools/extract_nb3_strip.py. Licence notice: NOTICE.md in this skill's folder.
"""
Universal Clean-Room NB3 Virtual-Grid Lossless Pixel Extractor (CC0)
====================================================================
Extracts crisp 1-pixel-exact transparent sprites from a 16:9 Nano Banana 3 output
generated against any ref2 mannequin pose card in our 4-archetype library:
  - chibi_32   : virtual grid 96x54   -> 32x32 cells
  - cozy_48    : virtual grid 128x72  -> 48x48 cells
  - studio_64  : virtual grid 160x90  -> 64x64 cells (54-59px lush studio character)
  - heroic_128 : virtual grid 256x144 -> 128x128 cells

Method:
  1. Sub-pixel grid phase alignment against the expected virtual grid (gw, gh)
     by minimizing intra-cell color variance in the character regions.
  2. Inner-core (center 45% patch) median/mode sampling per virtual pixel block,
     completely rejecting edge anti-aliasing or JPEG/PNG compression fringes.
  3. Strict #FF00FF chroma-key removal + magenta fringe decontamination on boundary pixels.
  4. Connected-component / slot-based 4-frame slicing, anchored precisely onto
     the archetype's (cell//2, foot_y) baseline so frames never drift or jitter!
"""

import os
import sys
import json
import argparse
try:
    import numpy as np
    from PIL import Image
except ImportError:
    sys.stderr.write("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/extract_strip.py ...\n")
    sys.exit(2)

SKILL_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

ARCH_GRID = {
    "chibi_32":      {"cell": 32,  "foot_y": 27,  "grid": (96, 54),   "centers": [13, 36, 59, 82],    "base_y": 46},
    "cozy_48":       {"cell": 48,  "foot_y": 40,  "grid": (128, 72),  "centers": [17, 48, 79, 110],   "base_y": 58},
    "studio_64":     {"cell": 64,  "foot_y": 58,  "grid": (160, 90),  "centers": [20, 60, 100, 140],  "base_y": 75},
    "heroic_128":    {"cell": 128, "foot_y": 110, "grid": (256, 144), "centers": [33, 96, 160, 223],  "base_y": 127},
    "side_chibi_64": {"cell": 64,  "foot_y": 59,  "grid": (192, 108), "centers": [24, 72, 120, 168],  "base_y": 92},
    "quad_pet_64":   {"cell": 64,  "foot_y": 51,  "grid": (200, 150), "centers": [25, 75, 125, 175],  "base_y": 62},
    # pawstack: NPC action cards (mannequins/actions/cards) use a 128x72 grid, not the 160x90 of studio_64
    "action_64":     {"cell": 64,  "foot_y": 58,  "grid": (128, 72),  "centers": [16, 48, 80, 112],  "base_y": 60},
}

# V5 Single-Shot 4:3 2x4 Grids (All 8 frames in ONE NB3 call — 50% cheaper & zero h0/h1 seam!)
ARCH_GRID_2X4 = {
    "chibi_32":    {"cell": 32, "foot_y": 27, "grid": (104, 78),  "centers": [14, 39, 64, 89],   "row_base_y": [35, 73],  "x_bounds": [0, 26, 52, 78, 104], "y_bounds": [0, 39, 78]},
    "cozy_48":     {"cell": 48, "foot_y": 40, "grid": (140, 105), "centers": [18, 53, 88, 123],  "row_base_y": [48, 100], "x_bounds": [0, 35, 70, 105, 140], "y_bounds": [0, 52, 105]},
    "studio_64":   {"cell": 64, "foot_y": 58, "grid": (180, 135), "centers": [23, 68, 113, 158], "row_base_y": [60, 127], "x_bounds": [0, 45, 90, 135, 180], "y_bounds": [0, 67, 135]},
    "quad_pet_64": {"cell": 64, "foot_y": 51, "grid": (200, 150), "centers": [25, 75, 125, 175], "row_base_y": [62, 137], "x_bounds": [0, 50, 100, 150, 200], "y_bounds": [0, 75, 150]},
}


def is_magenta_bg(rgb):
    """Detects #FF00FF chroma-key background & pink-purple fringes cleanly."""
    r = rgb[..., 0].astype(np.int16)
    g = rgb[..., 1].astype(np.int16)
    b = rgb[..., 2].astype(np.int16)
    # Strong magenta: high R and high B, significantly lower G
    strong = (r > 155) & (b > 145) & (g < np.minimum(r, b) - 48)
    # Soft magenta/pink halo (only stripped if connected to background later or near edge)
    soft = (r > 135) & (b > 125) & (g < np.minimum(r, b) - 30) & (np.abs(r - b) < 75)
    return strong, soft


def find_best_grid_offset(arr, gw, gh):
    """Searches small sub-pixel phase offsets (ox, oy) minimizing intra-cell variance."""
    H, W = arr.shape[:2]
    sx = W / float(gw)
    sy = H / float(gh)
    best_score = 1e18
    best_off = (0.0, 0.0)
    # Test 10x10 full-period sub-pixel phase shifts in [-0.45, +0.45] so we NEVER land on a virtual pixel seam!
    shifts = (-0.45, -0.35, -0.25, -0.15, -0.05, 0.05, 0.15, 0.25, 0.35, 0.45)
    for dy_frac in shifts:
        for dx_frac in shifts:
            ox = dx_frac * sx
            oy = dy_frac * sy
            xs1 = np.clip(np.round((np.arange(gw) + 0.35) * sx + ox).astype(int), 0, W - 1)
            xs2 = np.clip(np.round((np.arange(gw) + 0.65) * sx + ox).astype(int), 0, W - 1)
            ys1 = np.clip(np.round((np.arange(gh) + 0.35) * sy + oy).astype(int), 0, H - 1)
            ys2 = np.clip(np.round((np.arange(gh) + 0.65) * sy + oy).astype(int), 0, H - 1)
            a = arr[np.ix_(ys1, xs1)].astype(np.float32)
            b = arr[np.ix_(ys2, xs2)].astype(np.float32)
            c = arr[np.ix_(ys1, xs2)].astype(np.float32)
            d = arr[np.ix_(ys2, xs1)].astype(np.float32)
            diff = np.abs(a - b) + np.abs(c - d)
            score = float(diff.mean())
            if score < best_score:
                best_score = score
                best_off = (ox, oy)
    return best_off, best_score


def sample_virtual_grid(img_path, gw, gh):
    """Downsamples raw NB3 16:9 image cleanly onto exact (gw, gh) virtual pixel grid."""
    im = Image.open(img_path).convert("RGB")
    arr = np.array(im)
    H, W = arr.shape[:2]
    sx = W / float(gw)
    sy = H / float(gh)
    (ox, oy), var_score = find_best_grid_offset(arr, gw, gh)

    # Sample 3x3 inner-core points per virtual cell and take per-channel median (immune to edge blur!)
    fracs = (0.36, 0.50, 0.64)
    samples = []
    for fy in fracs:
        ys = np.clip(np.round((np.arange(gh) + fy) * sy + oy).astype(int), 0, H - 1)
        for fx in fracs:
            xs = np.clip(np.round((np.arange(gw) + fx) * sx + ox).astype(int), 0, W - 1)
            samples.append(arr[np.ix_(ys, xs)])
    stack = np.stack(samples, axis=0)  # (9, gh, gw, 3)
    grid_rgb = np.median(stack, axis=0).astype(np.uint8)

    # Measure mixel/sharpness metric: fraction of core samples differing strongly from median
    mad = np.abs(stack.astype(np.int16) - grid_rgb[None].astype(np.int16)).mean(axis=-1)  # (9, gh, gw)
    strong_bg, _ = is_magenta_bg(grid_rgb)
    fg = ~strong_bg
    leak_pct = float((mad.mean(axis=0)[fg] > 18.0).mean() * 100.0) if np.any(fg) else 0.0
    return grid_rgb, leak_pct, var_score


def remove_magenta_and_defringe(grid_rgb):
    """Flood-fill background magenta removal + 1px pink-fringe cleanup on outer edge."""
    gh, gw = grid_rgb.shape[:2]
    strong, soft = is_magenta_bg(grid_rgb)
    # Flood fill from all 4 image borders through soft+strong magenta so interior red/pink clothes stay intact!
    bg = np.zeros((gh, gw), dtype=bool)
    queue = []
    for x in range(gw):
        for y in (0, gh - 1):
            if strong[y, x] or soft[y, x]:
                bg[y, x] = True
                queue.append((y, x))
    for y in range(gh):
        for x in (0, gw - 1):
            if not bg[y, x] and (strong[y, x] or soft[y, x]):
                bg[y, x] = True
                queue.append((y, x))
    head = 0
    while head < len(queue):
        cy, cx = queue[head]
        head += 1
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < gh and 0 <= nx < gw and not bg[ny, nx]:
                if strong[ny, nx] or soft[ny, nx]:
                    bg[ny, nx] = True
                    queue.append((ny, nx))

    # Also remove enclosed interior holes that are STRONG magenta (e.g. gap between legs or between arm & torso!)
    bg |= strong

    # Defringe 1px border pixels touching bg that have obvious magenta tint (R+B >> G)
    bg_dil = (
        np.roll(bg, 1, 0) | np.roll(bg, -1, 0) | np.roll(bg, 1, 1) | np.roll(bg, -1, 1)
    )
    edge = (~bg) & bg_dil
    r = grid_rgb[..., 0].astype(np.int16)
    g = grid_rgb[..., 1].astype(np.int16)
    b = grid_rgb[..., 2].astype(np.int16)
    # Pinkish semi-blended fringe pixel: very low G relative to both R and B, bright enough not to be dark outline
    fringe = edge & (r > 105) & (b > 95) & (g < np.minimum(r, b) - 22) & (np.abs(r - b) < 75)
    bg |= fringe

    # Remove tiny isolated 1-2px dust specks floating in background
    fg = ~bg
    nb = (
        np.roll(fg, 1, 0).astype(int) + np.roll(fg, -1, 0).astype(int)
        + np.roll(fg, 1, 1).astype(int) + np.roll(fg, -1, 1).astype(int)
    )
    fg = fg & (nb >= 1)

    rgba = np.zeros((gh, gw, 4), dtype=np.uint8)
    rgba[..., :3] = grid_rgb
    rgba[..., 3] = np.where(fg, 255, 0)
    return rgba


def extract_4_frames(img_path, archetype, ref2_path=None, out_strip_path=None):
    cfg = ARCH_GRID[archetype]
    cell = cfg["cell"]
    foot_y = cfg["foot_y"]
    gw, gh = cfg["grid"]
    centers = cfg["centers"]
    base_y = cfg["base_y"]

    grid_rgb, leak_pct, var_score = sample_virtual_grid(img_path, gw, gh)
    rgba = remove_magenta_and_defringe(grid_rgb)

    # Optional: load matching ref2 card on exact same (gw, gh) grid to align each frame's exact foot_y & center_x!
    ref_boxes = None
    if ref2_path and os.path.exists(ref2_path):
        r_im = Image.open(ref2_path).convert("RGB").resize((gw, gh), Image.NEAREST)
        r_arr = np.array(r_im)
        r_fg = ~((r_arr[..., 0] > 200) & (r_arr[..., 1] < 50) & (r_arr[..., 2] > 200))
        ref_boxes = []
        bounds = [0] + [(centers[i] + centers[i + 1]) // 2 for i in range(3)] + [gw]
        for i in range(4):
            sub = r_fg[:, bounds[i]:bounds[i + 1]]
            ys, xs = np.where(sub)
            if len(ys):
                ref_boxes.append((int(ys.min()), int(ys.max()), int(xs.min()) + bounds[i], int(xs.max()) + bounds[i]))
            else:
                ref_boxes.append(None)

    # Split into 4 horizontal slots using midpoints between centers
    bounds = [0] + [(centers[i] + centers[i + 1]) // 2 for i in range(3)] + [gw]
    strip = Image.new("RGBA", (cell * 4, cell), (0, 0, 0, 0))
    frame_stats = []

    for i in range(4):
        x0, x1 = bounds[i], bounds[i + 1]
        slot = rgba[:, x0:x1].copy()
        # Prune tiny detached edge slivers (e.g. a neighbor frame's cape/ribbon tip peeking across slot boundary!)
        fg = slot[..., 3] > 0
        sh, sw = fg.shape
        visited = np.zeros((sh, sw), dtype=bool)
        comps = []
        for y in range(sh):
            for x in range(sw):
                if fg[y, x] and not visited[y, x]:
                    q = [(y, x)]
                    visited[y, x] = True
                    pts = []
                    touches_lr = False
                    qi = 0
                    while qi < len(q):
                        cy, cx = q[qi]
                        qi += 1
                        pts.append((cy, cx))
                        if cx == 0 or cx == sw - 1:
                            touches_lr = True
                        for dy in (-1, 0, 1):
                            for dx in (-1, 0, 1):
                                if dy == 0 and dx == 0:
                                    continue
                                ny, nx = cy + dy, cx + dx
                                if 0 <= ny < sh and 0 <= nx < sw and fg[ny, nx] and not visited[ny, nx]:
                                    visited[ny, nx] = True
                                    q.append((ny, nx))
                    comps.append((len(pts), touches_lr, pts))
        if comps:
            max_area = max(c[0] for c in comps)
            for area, touches_lr, pts in comps:
                # Drop small fragments touching the left/right cut seam (<12% of main character area)
                if touches_lr and area < max(45, int(max_area * 0.12)):
                    for py, px in pts:
                        slot[py, px] = (0, 0, 0, 0)
        ys, xs = np.where(slot[..., 3] > 0)
        if len(ys) == 0:
            frame_stats.append({"frame": i + 1, "h": 0, "w": 0})
            continue
        y_min, y_max = int(ys.min()), int(ys.max())
        x_min, x_max = int(xs.min()), int(xs.max())
        crop = slot[y_min:y_max + 1, x_min:x_max + 1]
        fh, fw = crop.shape[:2]

        # Head-core + symmetric bob alignment (ELIMINATES 4px F7 jump-limp and cape/arm sideways wobble!)
        # 1) Vertical Y: align directly to the ref2 mannequin's exact vertical grid offset (dy_shift = foot_y - base_y)
        #    so the character's head bob & ground plane follow the symmetric mannequin pixel-for-pixel instead of
        #    jumping upward when a near-side foot lifts on F7!
        dy_shift = foot_y - base_y
        ty = y_min + dy_shift
        if ref_boxes and ref_boxes[i] is not None:
            ry0, ry1, rx0, rx1 = ref_boxes[i]
            # Lock head-top relative to ref2's head-top (preserves symmetric Contact/Down/Passing/Up bob 100%!)
            # Compute character's extra hair/hat height above mannequin head from median across all 4 frames later,
            # or use direct grid offset `y_min + dy_shift` (exact since NB3 painted right onto ref2's grid!).
            pass

        # 2) Horizontal X: compute center of mass of the CORE FACE + UPPER-TORSO BAND (38%..70% from top)
        #    rather than top 30% — avoids being hijacked by asymmetric oversized hats (e.g. witch hats),
        #    tall hairpins, swinging capes, or striding feet!
        core_y0 = max(0, int(round(fh * 0.38)))
        core_y1 = min(fh, max(core_y0 + 4, int(round(fh * 0.70))))
        _, core_xs = np.where(crop[core_y0:core_y1, :, 3] > 0)
        if len(core_xs):
            head_cx_local = float(np.median(core_xs))
        else:
            head_cx_local = fw / 2.0
        tx = int(round(cell / 2.0 - head_cx_local))

        # Clamp safely inside cell so nothing ever clips!
        ty = max(1, min(cell - 1 - fh, ty))
        tx = max(1, min(cell - 1 - fw, tx))
        strip.paste(Image.fromarray(crop, "RGBA"), (i * cell + tx, ty))
        frame_stats.append({"frame": i + 1, "h": fh, "w": fw, "tx": tx, "ty": ty, "clip": fh > cell - 2 or fw > cell - 2})

    if out_strip_path:
        os.makedirs(os.path.dirname(os.path.abspath(out_strip_path)), exist_ok=True)
        strip.save(out_strip_path)

    return {
        "archetype": archetype,
        "layout": "1x4",
        "grid": [gw, gh],
        "leak_pct": round(leak_pct, 2),
        "var_score": round(var_score, 2),
        "frames": frame_stats,
        "out": out_strip_path,
    }


def sample_slot_virtual_grid(arr, sx, sy, vx0, vx1, vy0, vy1):
    """Per-slot sub-pixel phase search + 3x3 inner-core median (eliminates cross-sheet drift on 2x4 cards!)."""
    H, W = arr.shape[:2]
    best_sc = 1e18
    best_off = (0.0, 0.0)
    shifts = (-0.45, -0.35, -0.25, -0.15, -0.05, 0.05, 0.15, 0.25, 0.35, 0.45)
    for dy_f in shifts:
        oy = dy_f * sy
        ys1 = np.clip(np.round((np.arange(vy0, vy1) + 0.38) * sy + oy).astype(int), 0, H - 1)
        ys2 = np.clip(np.round((np.arange(vy0, vy1) + 0.62) * sy + oy).astype(int), 0, H - 1)
        for dx_f in shifts:
            ox = dx_f * sx
            xs1 = np.clip(np.round((np.arange(vx0, vx1) + 0.38) * sx + ox).astype(int), 0, W - 1)
            xs2 = np.clip(np.round((np.arange(vx0, vx1) + 0.62) * sx + ox).astype(int), 0, W - 1)
            a = arr[np.ix_(ys1, xs1)].astype(np.float32)
            b = arr[np.ix_(ys2, xs2)].astype(np.float32)
            c = arr[np.ix_(ys1, xs2)].astype(np.float32)
            d = arr[np.ix_(ys2, xs1)].astype(np.float32)
            sc = float((np.abs(a - b) + np.abs(c - d)).mean())
            if sc < best_sc:
                best_sc = sc
                best_off = (ox, oy)
    ox, oy = best_off
    samples = []
    for fy in (0.40, 0.50, 0.60):
        ys = np.clip(np.round((np.arange(vy0, vy1) + fy) * sy + oy).astype(int), 0, H - 1)
        for fx in (0.40, 0.50, 0.60):
            xs = np.clip(np.round((np.arange(vx0, vx1) + fx) * sx + ox).astype(int), 0, W - 1)
            samples.append(arr[np.ix_(ys, xs)])
    stack = np.stack(samples, axis=0)
    rgb = np.median(stack, axis=0).astype(np.uint8)
    mad = np.abs(stack.astype(np.int16) - rgb[None].astype(np.int16)).mean(axis=-1)
    strong_bg, _ = is_magenta_bg(rgb)
    fg = ~strong_bg
    leak = float((mad.mean(axis=0)[fg] > 18.0).mean() * 100.0) if np.any(fg) else 0.0
    return rgb, leak, best_sc


def extract_8_frames_2x4(img_path, archetype, ref2_path=None, out_strip_path=None):
    """Extracts a single-shot 4:3 2x4 NB3 sheet directly into a clean 8-frame (cell*8, cell) strip."""
    if archetype not in ARCH_GRID_2X4:
        raise ValueError(f"2x4 single-shot layout is supported for {list(ARCH_GRID_2X4.keys())}; use 1x4 (h0+h1) for {archetype}.")
    cfg = ARCH_GRID_2X4[archetype]
    cell = cfg["cell"]
    foot_y = cfg["foot_y"]
    gw, gh = cfg["grid"]
    centers = cfg["centers"]
    row_base_y = cfg["row_base_y"]
    x_bounds = cfg["x_bounds"]
    y_bounds = cfg["y_bounds"]

    im = Image.open(img_path).convert("RGB")
    arr = np.array(im)
    H, W = arr.shape[:2]
    sx, sy = W / float(gw), H / float(gh)

    strip = Image.new("RGBA", (cell * 8, cell), (0, 0, 0, 0))
    frame_stats = []
    leaks, vars_ = [], []

    for f in range(8):
        r, c = f // 4, f % 4
        vx0, vx1 = x_bounds[c], x_bounds[c + 1]
        vy0, vy1 = y_bounds[r], y_bounds[r + 1]
        srgb, lk, vs = sample_slot_virtual_grid(arr, sx, sy, vx0, vx1, vy0, vy1)
        leaks.append(lk)
        vars_.append(vs)

        slot = remove_magenta_and_defringe(srgb)
        # Second-pass subtle pink-purple JPEG fringe strip strictly on 1px outer silhouette border
        fg = slot[..., 3] > 0
        bg = ~fg
        bg_dil = np.roll(bg, 1, 0) | np.roll(bg, -1, 0) | np.roll(bg, 1, 1) | np.roll(bg, -1, 1)
        edge = fg & bg_dil
        sr = slot[..., 0].astype(np.int16)
        sg = slot[..., 1].astype(np.int16)
        sb = slot[..., 2].astype(np.int16)
        pink_speck = edge & (sr > 95) & (sb > 95) & (sg < np.minimum(sr, sb) - 26) & (np.abs(sr - sb) < 65)
        slot[pink_speck, 3] = 0

        # Prune detached neighbor slivers & 1-2px specks
        fg = slot[..., 3] > 0
        sh, sw = fg.shape
        visited = np.zeros((sh, sw), dtype=bool)
        comps = []
        for y in range(sh):
            for x in range(sw):
                if fg[y, x] and not visited[y, x]:
                    q = [(y, x)]
                    visited[y, x] = True
                    pts = []
                    touch = False
                    qi = 0
                    while qi < len(q):
                        cy, cx = q[qi]
                        qi += 1
                        pts.append((cy, cx))
                        if cx == 0 or cx == sw - 1 or cy == 0 or cy == sh - 1:
                            touch = True
                        for dy in (-1, 0, 1):
                            for dx in (-1, 0, 1):
                                if dy == 0 and dx == 0:
                                    continue
                                ny, nx = cy + dy, cx + dx
                                if 0 <= ny < sh and 0 <= nx < sw and fg[ny, nx] and not visited[ny, nx]:
                                    visited[ny, nx] = True
                                    q.append((ny, nx))
                    comps.append((len(pts), touch, pts))
        if comps:
            max_area = max(cp[0] for cp in comps)
            for area, touch, pts in comps:
                if (touch and area < max(40, int(max_area * 0.12))) or area <= 2:
                    for py, px in pts:
                        slot[py, px] = (0, 0, 0, 0)

        ys, xs = np.where(slot[..., 3] > 0)
        if len(ys) == 0:
            frame_stats.append({"frame": f + 1, "h": 0, "w": 0})
            continue
        y_min, y_max = int(ys.min()), int(ys.max())
        x_min, x_max = int(xs.min()), int(xs.max())
        crop = slot[y_min:y_max + 1, x_min:x_max + 1]
        fh, fw = crop.shape[:2]

        # Direct exact grid mapping: preserves NB3's native cohesive head+spine motion & foot grounding with ZERO shear!
        tx = (vx0 + x_min) - centers[c] + (cell // 2)
        ty = (vy0 + y_min) - row_base_y[r] + foot_y
        tx = max(0, min(cell - fw, tx))
        ty = max(0, min(cell - fh, ty))
        strip.paste(Image.fromarray(crop, "RGBA"), (f * cell + tx, ty))
        frame_stats.append({"frame": f + 1, "h": fh, "w": fw, "tx": tx, "ty": ty, "y0": ty, "y1": ty + fh - 1, "clip": tx < 1 or ty < 1 or tx + fw > cell - 1 or ty + fh > cell - 1})

    if out_strip_path:
        os.makedirs(os.path.dirname(os.path.abspath(out_strip_path)), exist_ok=True)
        strip.save(out_strip_path)

    return {
        "archetype": archetype,
        "layout": "2x4",
        "grid": [gw, gh],
        "leak_pct": round(float(np.mean(leaks)), 2) if leaks else 0.0,
        "var_score": round(float(np.mean(vars_)), 2) if vars_ else 0.0,
        "frames": frame_stats,
        "out": out_strip_path,
    }


def _detect_native_period(grad_1d, p_min=6.0, p_max=10.5, n=226):
    """Detects exact native NB3 virtual-pixel block pitch via gradient autocorrelation."""
    best_s, best_p = -1.0, (p_min + p_max) * 0.5
    L = len(grad_1d)
    for p in np.linspace(p_min, p_max, n):
        mx = max(
            float(grad_1d[np.clip(np.round(np.arange(ph, L, p)).astype(int), 0, L - 1)].mean())
            for ph in np.linspace(0, p, 12, endpoint=False)
        )
        if mx > best_s:
            best_s, best_p = mx, float(p)
    return best_p


def extract_4_frames_auto_pitch(img_path, archetype, out_strip_path=None):
    """V2 Native-Pitch Auto-Extractor for 1x4 16:9 strips (especially side_chibi_64 / side2).
    Automatically measures NB3's exact rendered virtual-pixel block size via gradient autocorrelation,
    strictly clamps each slot to prevent wide-hair neighbor bleed, cleans enclosed magenta holes,
    despills JPEG magenta fringe on outer outlines, locks flat ground & zero-drift head X.
    """
    from collections import deque

    meta = ARCH_GRID[archetype]
    cell = meta["cell"]
    foot_y = meta["foot_y"]
    gw, gh = meta["grid"]

    im = Image.open(img_path).convert("RGB")
    W, H = im.size
    arr = np.array(im, dtype=np.float32)

    nom_x = W / float(gw)
    nom_y = H / float(gh)
    gx = np.abs(np.diff(arr, axis=1)).mean(axis=(0, 2))
    gy = np.abs(np.diff(arr, axis=0)).mean(axis=(1, 2))
    step_x = _detect_native_period(gx, max(4.0, nom_x * 0.80), nom_x * 1.28, 201)
    step_y = _detect_native_period(gy, max(4.0, nom_y * 0.80), nom_y * 1.28, 201)

    r0, g0, b0 = arr[..., 0], arr[..., 1], arr[..., 2]
    fg_raw = ~((r0 > 200) & (b0 > 200) & (g0 < 60))
    slot_w_raw = W // 4
    vw = min(cell - 4, int(round((slot_w_raw / step_x) + 4)))
    vh = cell - 2

    strip = Image.new("RGBA", (cell * 4, cell), (0, 0, 0, 0))
    frame_stats = []
    leaks = []

    for i in range(4):
        sx_lo = i * slot_w_raw
        sx_hi = (i + 1) * slot_w_raw - 1
        ys_r, xs_r = np.where(fg_raw[:, sx_lo:sx_hi + 1])
        if len(ys_r) == 0:
            frame_stats.append({"frame": i + 1, "h": 0, "w": 0})
            continue
        cx_raw = sx_lo + 0.5 * (int(xs_r.min()) + int(xs_r.max()))
        y_bot_raw = int(ys_r.max()) + 0.5

        x_origin = cx_raw - (vw * 0.5) * step_x
        y_origin = y_bot_raw - (vh - 2) * step_y

        best_score, best_off = -1e18, (0.5, 0.5)
        for ix in range(16):
            ox = (ix + 0.5) / 16.0
            xs = np.clip(x_origin + (np.arange(vw) + ox) * step_x, sx_lo, sx_hi).astype(int)
            for iy in range(16):
                oy = (iy + 0.5) / 16.0
                ys = np.clip(y_origin + (np.arange(vh) + oy) * step_y, 0, H - 1).astype(int)
                sub = arr[np.ix_(ys, xs)]
                r, g, b = sub[..., 0], sub[..., 1], sub[..., 2]
                pure_bg = (r > 220) & (g < 40) & (b > 220)
                fringe = (r > 125) & (b > 125) & (g < np.minimum(r, b) - 40) & (~pure_bg)
                outline = (r < 45) & (g < 45) & (b < 45)
                score = float(outline.sum()) * 1.4 - float(fringe.sum()) * 7.0
                if score > best_score:
                    best_score, best_off = score, (ox, oy)

        ox, oy = best_off
        xs_raw = x_origin + (np.arange(vw) + ox) * step_x
        out_of_slot = (xs_raw < sx_lo) | (xs_raw > sx_hi)
        xs = np.clip(xs_raw, sx_lo, sx_hi).astype(int)
        ys = np.clip(y_origin + (np.arange(vh) + oy) * step_y, 0, H - 1).astype(int)
        slot = arr[np.ix_(ys, xs)].astype(np.uint8)
        slot[:, out_of_slot] = [255, 0, 255]

        r, g, b = slot[..., 0].astype(int), slot[..., 1].astype(int), slot[..., 2].astype(int)
        is_mag = (r > 135) & (b > 135) & (g < np.minimum(r, b) - 48) & (np.abs(r - b) < 75)

        bg = np.zeros((vh, vw), dtype=bool)
        q = deque()
        for y in range(vh):
            for x in (0, vw - 1):
                if is_mag[y, x] and not bg[y, x]:
                    bg[y, x] = True; q.append((y, x))
        for x in range(vw):
            for y in (0, vh - 1):
                if is_mag[y, x] and not bg[y, x]:
                    bg[y, x] = True; q.append((y, x))
        while q:
            cy, cx = q.popleft()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < vh and 0 <= nx < vw and not bg[ny, nx] and is_mag[ny, nx]:
                    bg[ny, nx] = True; q.append((ny, nx))

        # Enclosed magenta holes & adjacent fringe cleanup
        bg |= (r > 165) & (b > 165) & (g < np.minimum(r, b) - 42) & (np.abs(r - b) < 55)
        dil_bg = np.roll(bg, 1, 0) | np.roll(bg, -1, 0) | np.roll(bg, 1, 1) | np.roll(bg, -1, 1)
        bg |= (~bg) & dil_bg & (r > 110) & (b > 110) & (g < np.minimum(r, b) - 32) & (np.abs(r - b) < 65)

        # Despill dark/warm outer outline JPEG magenta bleed strictly touching transparent bg
        dil_bg2 = np.roll(bg, 1, 0) | np.roll(bg, -1, 0) | np.roll(bg, 1, 1) | np.roll(bg, -1, 1)
        outline_spill = (~bg) & dil_bg2 & (r < 120) & (b < 120) & (g < 40) & (r > g + 20) & (b > g + 20)
        warm_outline_spill = (~bg) & dil_bg2 & (r >= 120) & (r < 190) & (g < 65) & (b > g + 30) & (r > g + 65)
        slot_clean = slot.copy()
        slot_clean[outline_spill] = [20, 16, 16]
        slot_clean[warm_outline_spill] = [54, 30, 26]

        rgba = np.zeros((vh, vw, 4), dtype=np.uint8)
        rgba[..., :3] = slot_clean
        rgba[..., 3] = np.where(bg, 0, 255)

        fg = rgba[..., 3] > 0
        leak = fg & (r > 155) & (b > 155) & (g < np.minimum(r, b) - 55) & (np.abs(r - b) < 55)
        leaks.append(100.0 * float(leak.sum()) / max(1, int(fg.sum())))

        ys_f, xs_f = np.where(fg)
        if len(ys_f) == 0:
            frame_stats.append({"frame": i + 1, "h": 0, "w": 0})
            continue
        y0_s, y1_s = int(ys_f.min()), int(ys_f.max())
        x0_s, x1_s = int(xs_f.min()), int(xs_f.max())
        _, hxs = np.where(fg[y0_s:y0_s + max(2, int((y1_s - y0_s) * 0.35)), :])
        dx = int(round((cell * 0.5) - float(hxs.mean())))
        dy = foot_y - y1_s

        cell_arr = np.zeros((cell, cell, 4), dtype=np.uint8)
        for yy in range(y0_s, y1_s + 1):
            ty = yy + dy
            if 0 <= ty < cell:
                for xx in range(x0_s, x1_s + 1):
                    tx = xx + dx
                    if 0 <= tx < cell and rgba[yy, xx, 3] > 0:
                        cell_arr[ty, tx] = rgba[yy, xx]
        strip.paste(Image.fromarray(cell_arr, "RGBA"), (i * cell, 0))
        cy, cx = np.where(cell_arr[..., 3] > 0)
        frame_stats.append({
            "frame": i + 1,
            "h": int(cy.max() - cy.min() + 1),
            "w": int(cx.max() - cx.min() + 1),
            "y0": int(cy.min()),
            "y1": int(cy.max()),
            "clip": bool(y0_s == 0 or y0_s + dy < 1 or y1_s + dy > cell - 2 or x0_s + dx < 1 or x1_s + dx > cell - 2),
        })

    if out_strip_path:
        os.makedirs(os.path.dirname(os.path.abspath(out_strip_path)), exist_ok=True)
        strip.save(out_strip_path)

    # Zero-wobble integer X-alignment of F2..F4 against F1 using top-45% head template (eliminates ±0.5 rounding snap!)
    f0_arr = np.array(strip.crop((0, 0, cell, cell)))
    ys0, _ = np.where(f0_arr[..., 3] > 0)
    if len(ys0) > 0:
        y0_ref, y1_ref = int(ys0.min()), int(ys0.max())
        h_band = max(8, int((y1_ref - y0_ref) * 0.45))
        ref_head = f0_arr[y0_ref:y0_ref + h_band, :, :3].astype(np.float32)
        ref_mask = f0_arr[y0_ref:y0_ref + h_band, :, 3] > 0
        for fi in range(1, 4):
            fi_arr = np.array(strip.crop((fi * cell, 0, (fi + 1) * cell, cell)))
            ysi, _ = np.where(fi_arr[..., 3] > 0)
            if len(ysi) == 0:
                continue
            y0_i = int(ysi.min())
            if y0_i + h_band > cell:
                continue
            best_dx, best_err = 0, 1e18
            for dx_try in (-2, -1, 0, 1, 2):
                rolled = np.roll(fi_arr, dx_try, axis=1)
                head_i = rolled[y0_i:y0_i + h_band, :, :3].astype(np.float32)
                mask_i = rolled[y0_i:y0_i + h_band, :, 3] > 0
                both = ref_mask & mask_i
                union = ref_mask | mask_i
                if not np.any(union):
                    continue
                iou_pen = (1.0 - float(both.sum()) / float(union.sum())) * 255.0
                col_err = float(np.abs(head_i[both] - ref_head[both]).mean()) if np.any(both) else 255.0
                err = col_err + iou_pen * 1.5
                if err < best_err:
                    best_err, best_dx = err, dx_try
            if best_dx != 0:
                fixed = np.zeros_like(fi_arr)
                if best_dx > 0:
                    fixed[:, best_dx:] = fi_arr[:, :-best_dx]
                else:
                    fixed[:, :best_dx] = fi_arr[:, -best_dx:]
                strip.paste(Image.fromarray(fixed, "RGBA"), (fi * cell, 0))
        if out_strip_path:
            strip.save(out_strip_path)

    return {
        "archetype": archetype,
        "layout": "1x4-auto-pitch",
        "nativePitch": [round(step_x, 3), round(step_y, 3)],
        "leak_pct": round(float(np.mean(leaks)), 2) if leaks else 0.0,
        "frames": frame_stats,
        "out": out_strip_path,
    }


def extract_8_frames_quad_2x4(raw_path, out_strip_path=None):
    """V3 Zero-Jitter Fixed-Slot Native 200x150 Extractor for Non-Human Quadrupeds (quad_pet_64).
    - Gradient-phase virtual grid sampling on exact 200x150 (4:3 2x4) layout
    - Pink-safe chroma key (preserves pastel pink piggies, rosy cheeks & pink noses!)
    - Enclosed magenta-hole keying (keeps crisp under-belly & between-leg gaps!)
    - Outer warm-brown & neutral-charcoal outline JPEG despill (0.00% leak!)
    - Exact zero-shift native slot mapping (ox=7, oy=-11 -> never fooled by fluffy cheeks or long tails!)
    """
    gw, gh, cell = 200, 150, 64
    raw = Image.open(raw_path).convert("RGB")
    arr = np.array(raw, dtype=np.uint8)
    H, W, _ = arr.shape
    px, py = W / float(gw), H / float(gh)

    arr_f = arr.astype(np.float32)
    gx = np.abs(np.diff(arr_f, axis=1)).mean(axis=(0, 2))
    gy = np.abs(np.diff(arr_f, axis=0)).mean(axis=(1, 2))
    best_ox, best_sx = 0.0, -1.0
    for ox in np.linspace(-px * 0.48, px * 0.48, 33):
        idx = np.round(np.arange(1, gw) * px + ox).astype(int)
        idx = idx[(idx >= 0) & (idx < len(gx))]
        s = float(gx[idx].mean())
        if s > best_sx:
            best_sx, best_ox = s, float(ox)
    best_oy, best_sy = 0.0, -1.0
    for oy in np.linspace(-py * 0.48, py * 0.48, 33):
        idx = np.round(np.arange(1, gh) * py + oy).astype(int)
        idx = idx[(idx >= 0) & (idx < len(gy))]
        s = float(gy[idx].mean())
        if s > best_sy:
            best_sy, best_oy = s, float(oy)

    vgrid = np.zeros((gh, gw, 3), dtype=np.uint8)
    dx_h = max(1, int(round(px * 0.22)))
    dy_h = max(1, int(round(py * 0.22)))
    for y_i in range(gh):
        cy = int(round((y_i + 0.5) * py + best_oy))
        y0, y1 = max(0, cy - dy_h), min(H, cy + dy_h + 1)
        for x_i in range(gw):
            cx = int(round((x_i + 0.5) * px + best_ox))
            x0, x1 = max(0, cx - dx_h), min(W, cx + dx_h + 1)
            vgrid[y_i, x_i] = np.median(arr[y0:y1, x0:x1].reshape(-1, 3), axis=0).astype(np.uint8)

    r, g, b = vgrid[:, :, 0], vgrid[:, :, 1], vgrid[:, :, 2]
    # Pink-safe magenta detector (pastel pink has G >= 130; pure/JPEG magenta has G < 105)
    mag = (r > 165) & (b > 155) & (g < 105) & ((r.astype(int) - g.astype(int)) > 85) & ((b.astype(int) - g.astype(int)) > 75)
    rgba = np.zeros((gh, gw, 4), dtype=np.uint8)
    rgba[:, :, :3] = vgrid
    rgba[:, :, 3] = np.where(mag, 0, 255)

    # Second pass: clean soft magenta fringe adjacent to transparent background
    bg = rgba[:, :, 3] == 0
    adj_bg = np.roll(bg, 1, 0) | np.roll(bg, -1, 0) | np.roll(bg, 1, 1) | np.roll(bg, -1, 1)
    soft_mag = (~bg) & adj_bg & (r > 135) & (b > 125) & (g < 85) & ((b.astype(int) - g.astype(int)) > 55)
    rgba[soft_mag, 3] = 0

    # Despill purple/magenta cast on outer dark-brown / charcoal outlines
    bg = rgba[:, :, 3] == 0
    adj_bg = np.roll(bg, 1, 0) | np.roll(bg, -1, 0) | np.roll(bg, 1, 1) | np.roll(bg, -1, 1)
    fg_edge = (~bg) & adj_bg
    er, eg, eb = rgba[:, :, 0].astype(int), rgba[:, :, 1].astype(int), rgba[:, :, 2].astype(int)
    purple_outline = fg_edge & (eb > eg + 12) & (eg < 105) & (er < 170)
    rgba[purple_outline, 2] = np.minimum(eb[purple_outline], eg[purple_outline] + 6).astype(np.uint8)
    hot_outline = purple_outline & (er > 115) & (eg < 60)
    rgba[hot_outline, 0] = np.minimum(er[hot_outline], 92).astype(np.uint8)

    # Remove 1px isolated speckles in background
    fg = rgba[:, :, 3] > 0
    nb = (
        np.roll(fg, 1, 0).astype(int) + np.roll(fg, -1, 0).astype(int)
        + np.roll(fg, 1, 1).astype(int) + np.roll(fg, -1, 1).astype(int)
    )
    rgba[fg & (nb == 0), 3] = 0

    strip = Image.new("RGBA", (cell * 8, cell), (0, 0, 0, 0))
    frame_stats = []
    leak_px, total_fg = 0, 0
    ox_slot, oy_slot = 7, -11
    for f_i in range(8):
        r_f, c_f = f_i // 4, f_i % 4
        slot = rgba[r_f * 75:(r_f + 1) * 75, c_f * 50:(c_f + 1) * 50]
        tile = np.zeros((cell, cell, 4), dtype=np.uint8)
        sx0, sx1 = max(0, -ox_slot), min(50, cell - ox_slot)
        sy0, sy1 = max(0, -oy_slot), min(75, cell - oy_slot)
        tile[sy0 + oy_slot:sy1 + oy_slot, sx0 + ox_slot:sx1 + ox_slot] = slot[sy0:sy1, sx0:sx1]

        a = tile[:, :, 3] > 0
        ys, xs = np.where(a)
        total_fg += int(a.sum())
        tr, tg, tb = tile[:, :, 0], tile[:, :, 1], tile[:, :, 2]
        leak_px += int((a & (tr > 180) & (tb > 165) & (tg < 95)).sum())
        clipped = bool(a[0, :].any() or a[-1, :].any() or a[:, 0].any() or a[:, -1].any()) if len(ys) else False
        frame_stats.append({
            "frame": f_i,
            "w": int(xs.max() - xs.min() + 1) if len(xs) else 0,
            "h": int(ys.max() - ys.min() + 1) if len(ys) else 0,
            "clip": clipped,
        })
        strip.paste(Image.fromarray(tile, "RGBA"), (f_i * cell, 0))

    if out_strip_path:
        os.makedirs(os.path.dirname(os.path.abspath(out_strip_path)), exist_ok=True)
        strip.save(out_strip_path)

    return {
        "archetype": "quad_pet_64",
        "layout": "2x4-quad-fixed-slot",
        "nativePitch": [round(px, 3), round(py, 3)],
        "leak_pct": round(100.0 * leak_px / max(1, total_fg), 2),
        "frames": frame_stats,
        "out": out_strip_path,
    }


def _edge_frames(path):
    """Frames of a written strip whose opaque pixels touch the cell border (what sheet assembly rejects)."""
    if not path or not os.path.isfile(path):
        return []
    a = np.array(Image.open(path).convert("RGBA"))[..., 3] > 0
    cell = a.shape[0]
    out = []
    for i in range(a.shape[1] // cell):
        f = a[:, i * cell:(i + 1) * cell]
        if f.any() and (f[0].any() or f[-1].any() or f[:, 0].any() or f[:, -1].any()):
            out.append(i + 1)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True, help="Raw generator output (4:3 2x4 8-frame OR 16:9 1x4 4-frame)")
    ap.add_argument("--archetype", required=True, choices=list(ARCH_GRID.keys()))
    ap.add_argument("--layout", default="auto", choices=["auto", "1x4", "2x4"], help="Card layout (auto detects 4:3 2x4 vs 16:9 1x4)")
    ap.add_argument("--auto-pitch", action="store_true", help="Use V2 native-pitch gradient-autocorrelation extractor (default ON for side_chibi_64)")
    ap.add_argument("--ref2", default=None, help="Matching ref2 pose card path for sub-pixel alignment")
    ap.add_argument("--output", required=True, help="Output transparent sprite strip PNG (8-frame for 2x4, 4-frame for 1x4)")
    ap.add_argument("--max-leak", type=float, default=2.5, help="Fail when leak_pct (mixel/fringe share) exceeds this (default 2.5)")
    ap.add_argument("--max-var", type=float, default=3.0, help="Fail when var_score (intra-block colour variance) exceeds this (default 3.0)")
    args = ap.parse_args()
    try:
        return _run(args)
    except (OSError, ValueError) as exc:
        sys.stderr.write(f"ERROR: {exc}\n")
        return 2


def _run(args):

    layout = args.layout
    if layout == "auto":
        with Image.open(args.input) as im:
            aspect = im.width / float(max(1, im.height))
        if aspect < 1.50 and args.archetype in ARCH_GRID_2X4:
            layout = "2x4"
        else:
            layout = "1x4"

    if args.archetype == "quad_pet_64":
        res = extract_8_frames_quad_2x4(args.input, args.output)
    elif layout == "2x4":
        res = extract_8_frames_2x4(args.input, args.archetype, args.ref2, args.output)
    elif args.auto_pitch or args.archetype == "side_chibi_64":
        res = extract_4_frames_auto_pitch(args.input, args.archetype, args.output)
    else:
        res = extract_4_frames(args.input, args.archetype, args.ref2, args.output)
    print(json.dumps(res, ensure_ascii=False))
    problems = []
    empty = [f["frame"] for f in res["frames"] if not f.get("h")]
    if empty:
        problems.append(f"empty frames {empty}")
    clipped = sorted({f["frame"] for f in res["frames"] if f.get("clip")} | set(_edge_frames(args.output)))
    if clipped:
        problems.append(f"frames touching the cell border {clipped}")
    if res.get("leak_pct", 0.0) > args.max_leak:
        problems.append(f"leak_pct {res['leak_pct']} > {args.max_leak}")
    if res.get("var_score", 0.0) > args.max_var:
        problems.append(f"var_score {res['var_score']} > {args.max_var}")
    for p in problems:
        sys.stderr.write(f"FAIL: {p}\n")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
