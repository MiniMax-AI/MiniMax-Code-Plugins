<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, SKILL.md and v62-studio-production-gates.md (upstream references folder). Licence notice: NOTICE.md in this skill's folder. -->
# Workflow: modes A, B and C

Paths below are relative to the scene folder the user owns, e.g. `pixel_scenes/<scene>/` with `maps/`, `work/`, `raw/`, `audit/`. Every generator step names its contract in `generator-contracts.md`; run none of them without `paid-spend` (ops-and-platform pack), and none for a new look without `look-change`.

## Before any mode
1. Agree the tier (start at 640x360, 9 tiles) and the world scale (32 ortho px/m, or 24 for compact scenes). Scale up only after the small scene passes the audit and looks sharp at 300%.
2. Pick exactly one mode. A for new worlds and connected towns; B to rebuild a 2D isometric layout in a new worldview without 3D; C to change a frozen master.
3. Generation hygiene for every call: one call at a time per built-in tool (2-4 only for non-overlapping wavefront tiles where the tool allows); at most one retry after 15 s on HTTP 503; never retry HTTP 429. JPEG outputs: commit with `--extract median`.

## Mode A: 3D greybox to 5.25x pixel scene

### Stage 0: greybox and pre-paint structural audit
1. Build the greybox (`greybox-authoring.md`) and export the map set (`engine-adapters.md`). Check: `python3 scripts/scene_maps.py check-maps --maps-dir maps`.
2. Read-only structural audit before painting anything; the generator copies every greybox defect into every tile:
   - `python3 scripts/scene_maps.py contact-sheet --image maps/01_color.png --out audit/contact.png --scale 2 [--mark-x 192]` (six panels at 200%, red line on a cross-zone locked edge) and open it;
   - look for AC units clipping windows, signs hitting lamps, balconies or eaves interpenetrating, half-sliced doors and windows at corners, benches or stalls clipping walls, floating ropes and antennas, roof openings mismatched to slope, vehicles or boats cut by the frame edge;
   - in `05_walk_nav.png`, no vertical retaining wall or canal bank tagged walkable stone (B = 200); stair top landings stay reachable;
   - multi-zone worlds from one seeded script: keep the random-call order when editing zone K+1 and prove 0 px diff on all five maps of zone K.

### Stage 1: colour blockout (only for raw clay or muddy greybox colours)
G-BLOCKOUT, then check alignment with a 50% overlay against `01_color.png` before stage 2.

### Stage 2: C0 style swatch (pilot gate)
1. `python3 scripts/domino_v52.py init --guide maps/01_color.png --hard-mask maps/02_hard_mask.png --out work [--double-key] [--erode-margin 12]`. `--double-key` blurs organic zones outside the hard mask so the generator invents texture there and keeps hard edges crisp.
2. `python3 scripts/domino_v52.py guide --work work --tile C0`, generate G-C0, show it to the owner at 300%. Batch tiles only after the owner picks.
3. `python3 scripts/domino_v52.py commit --work work --tile C0 --raw raw/C0.png --max-shift 3`.
4. Crop a cool-grey road twin (1344x756, nearest upscale of a verified ground area with R-B <= 12) to anchor every street, plaza and bridge tile.

### Stage 3: domino reforge
- 640x360: T1..T8 in plan order, each `guide` -> G-TILE -> `commit --max-shift 3`.
- 1280x720: even/odd wavefront (`scene-contract.md`), up to 4 workers in wave 1 and 3 in wave 2, all on one work dir.
- A refused commit (exit 1) is regenerated; `--force` is for a documented owner exception only and is recorded in `plan.json`.

### Stage 4: restitch, audit, repair
1. `python3 scripts/domino_v52.py restitch --work work --out Master_DP.png --margin 12` (exit 1 while any tile is uncommitted).
2. `python3 scripts/audit_map_completeness.py --master Master_DP.png --maps-dir maps --out-dir audit --max-rb 18 --max-delta-rb 15`. Open `audit/audit_3d_completeness_overlay.png`.
3. Repair every flag:
   - seam, missing prop, ghost remnant spanning tiles: `domino_v52.py bridge-guide --master Master_DP.png --base-guide work/base_guide.png --ox X --oy Y --patch-roi x0,y0,x1,y1 --out-dir bridge` (patch_roi is tile-local), G-BRIDGE, `domino_v52.py bridge-apply --master Master_DP.png --bridge-dir bridge --raw raw/bridge.png --out Master_v2.png`;
   - isolated micro-defect (odd signboard, clipped opening, floating pots): `domino_v52.py patch-guide --master <m> --x X --y Y --size 200 --out-dir patch`, G-PATCH, `domino_v52.py patch-apply --master <m> --patch-dir patch --raw raw/patch.png --roi x0,y0,x1,y1 --out <new>` (ROI is patch-local);
   - warm drift from an earlier wave: regenerate the drifted tiles, or normalise only ground stone pixels (`nav B == 200`, `D == 0`, greybox saturation <= 32) and leave props untouched.
4. Re-run the audit after every repair until exit 0. A partial edit of any tile also ends with restitch plus audit.

### Stage 5: freeze and parity
1. `python3 scripts/domino_v52.py lock-master --master Master-Final.png --out-json Master-Final.lock.json --chmod-readonly`.
2. `python3 scripts/qa_scene_audit.py --master Master-Final.png --sha-json Master-Final.lock.json` (add `--underbed`/`--water-map` when water exists: `scene_maps.py underbed` builds it).
3. Composite 1:1 tree sprites into the empty pits and a real 1:1 character (from `pixel-character-craft`) at 2-3.2x zoom to confirm outline weight, lighting and door/counter scale. Owner review via `look-change`.

## Mode B: pure-2D reskin (640x360, no 3D)
1. Step-1 shell: G-SHELL (exterior) or G-SHELL-INTERIOR (empty interior, floors kept). Purge source-culture tropes, characters, weather and UI.
2. `python3 scripts/domino_tile_tools.py grid --src raw/shell.png --out-640 shell_640.png --out-grid shell_grid.png`; inspect on the 64x36 grid.
3. Nine chained tiles (order in `scene-contract.md`): `domino_tile_tools.py hybrid-guide --canvas <current 640> --x0 X --y0 Y --point-top N --point-right N --out guide.png`, G-TILE-2D, then `domino_tile_tools.py verify-composite --canvas <current 640> --tile-raw raw/T.png --tile-256 T_256.png --x0 X --y0 Y --out <next 640>` (exit 1 and nothing written unless shift is (+0,+0)).
4. Interiors: birth furniture directly at 5.25x on the empty floor (G-TILE-2D with the props listed), never wipe floors with scripts.
5. `domino_tile_tools.py seam-audit --master final_640.png --out-1080p final_1080.png --out-audit seams_300.png [--ref-640 shell_640.png --out-compare compare.png]`, open the four junction crops, and run `audit_map_completeness.py --master final_640.png --out-dir audit` (seams and pure black; the map checks skip without maps).
6. Ground hue fix across a seam without new geometry: 4-connected flood fill from verified ground seeds, stopped by 1 px dark outlines (mean RGB < 58) and a hue test, never a rectangle around props; prove 0 prop pixels changed and inspect at 300%.

## Mode C: frozen master changes
Read `lossless-reforge.md`. In short: freeze the master (`domino_v52.py lock-master`), work on a staging copy, paint replacements in context at 5.25x (G-PROP) or 1:1 (G-PATCH), extract with `asset_extractor_v2.py`, export per-zone binary-alpha layers and prove them with `domino_v52.py verify-layers --master <ro.png> --working <staging.png> --manifest <manifest> --sha-json <lock>` (MAE must be 0), then re-run the full audit.

## Next
Stepped pixel water, walk and elevation SDF navigation, runtime lighting over the cool-grey albedo, Y-sorted trees and Bayer x-ray occlusion: `pixel-water-and-25d-layers`.
