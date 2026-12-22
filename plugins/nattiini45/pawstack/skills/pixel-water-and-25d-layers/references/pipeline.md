<!-- Adapted from Pixel Barista (MIT; CC0-1.0 art), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, SKILL.md and README.md. Licence notice: NOTICE.md in this skill's folder. -->
# Pipeline: static scene to playable layers

Run commands from this skill's folder; outputs go to your paths, never into the skill. Layer formats: `references/layer-contract.md`. Water math: `references/water-archetypes.md`.

## 0. Prove the tools

```
python3 scripts/make_fixture.py --out fx
python3 scripts/pixel_layer_utils.py check-water fx/water.png
python3 scripts/qa_walk_depth.py fx/base_clean.png fx/walk.png fx/depth.png --meta fx/scene_meta.json --out fx/qa_walk.png
python3 scripts/make_fixture.py --out fx_bad --defect floor-leak
python3 scripts/qa_walk_depth.py fx_bad/base_clean.png fx_bad/walk.png fx_bad/depth.png
```
The clean fixture passes (exit 0); the defect run must exit 1. Defects: `stray-island`, `floor-leak`, `elev-cliff`, `bad-anchor`, `binary-walk` (qa_walk_depth.py), `water-aa` (check-water), `overclean` (compare), `corrupt-png`, `png16`, `interlaced` (every reader exits 2). The fixture proves tools and ports, not looks.

## 1. Audit the scene

1. `python3 scripts/pixel_layer_utils.py grid scene.png grid.png` draws a line every 64x36 px (10x10 cells on 640x360). Open it; map coastlines, chutes, exposed versus submerged rocks, stairs, bridges and overhangs.
2. Sample the real RGB of floors, water beds, foam, rocks and foliage before writing any colour test: sunlit stone can pass a "red minus blue" floor test, and fixed thresholds miss it.

## 2. Water map and clean base

1. Assign the water type per pixel; protect dry props, bridges, boats, exposed boulders, lily pads and lotus flowers as 0.
2. Fill G and B with `edt_2d` distances (guarded Felzenszwalb transform: rows without seeds no longer crash on `INF - INF`): ocean and swash from the mean waterline plus exposed obstacles only; waterfall height above the plunge line plus edge distance; pool and creek bank distance plus plunge or obstacle distance.
3. Clean frozen foam into `base_clean.png` (rule in `references/water-archetypes.md`).
4. Gates: `check-water water.png` exits 0; `compare scene.png base_clean.png --min-identical 95` exits 0.

## 3. Walk, elevation and depth

**Maps from `pixel-scene-craft`:** `python3 scripts/pixel_layer_utils.py from-scene --maps-dir <maps> --out-dir <layers>` re-encodes `05_depth16.png` (D = R x 256 + B) as `depth.png` (D = 2R + (B >= 128)) and copies `05_walk_nav.png` to `walk.png`; it exits 1 on depth over 510, partial alpha, depth 0 or unknown tags instead of clipping. Build `water.png` from `06_water_map.png` zones with section 2. Never load `05_depth16.png` as `depth_map` directly.

**Route A, a 3D greybox exists** (for example a Blender scene behind the art from `pixel-scene-craft`): raycast it instead of tracing 2D shapes. Procedure only; no script ships for it.
1. Split visible meshes into floor (floors, rugs, treads, paths) and obstacles (walls, pillars, furniture, doors, planters); tag arches, pendant lamps and canopies 128; skip only glass panes, never solid mullions.
2. Cast one orthographic ray per scene pixel from the art's own camera; store camera-axis hit distance in 16 bits (R, G), tag in B, `A = 255` on obstacles. At runtime compare each sprite row's camera distance with the scene's: no colour thresholds, automatic multi-storey sorting.
3. Navigation: 10 cm world grid, five-point max-z floor sample (+-6 cm) to bridge seams, capsule rays (r about 0.22 m, z + 0.10 to + 1.60 m) against obstacles, BFS with `|dz| <= 0.28 m` so real stairs connect.

**Route B, image only:**
1. Paint walkable areas (R 255), elevation ramps (`G = round(elev_z * 4)`) and surfaces (B); then `python3 scripts/pixel_layer_utils.py encode-walk walk_bin.png walk.png`.
2. Extract 1 px occluder silhouettes with `flood_bg_extract` from a box perimeter over sampled floor colours plus `close_mask`; never rectangles. Every walk-behind element counts: each bamboo culm (gaps stay open), every shoreline boulder, front rails and pillars, foreground trees (tag 128).
3. Encode each occluder with its ground-contact depth (`encode_depth_v2` with `exact_depth`).
4. Optional navigation polygons: `python3 scripts/pixel_layer_utils.py nav-polys walk.png nav.json` (`nav_polygons` loops for `scene_meta.json`).

## 4. Offline QA, before any engine wiring

```
python3 scripts/pixel_layer_utils.py qa-water base_clean.png water.png qa_4frames.png
python3 scripts/qa_walk_depth.py base_clean.png walk.png depth.png --meta scene_meta.json --out qa_walk_depth.png
```
- `qa-water`: 2x2 strip at t = 0, 0.5, 1.0, 1.5 s (`--crop X0 Y0 X1 Y1`, `--times`, direction flags). Open it and look for frozen foam doubling, dot grids, reef blobs, herringbone falls, white outlines on shaded banks, zebra stripes on lakes.
- `qa_walk_depth.py` fails (exit 1) on: binary walk R, off-contract depth tags, stray walkable islands under 80 px, floor leaks (more than 30 % of a 5x3 foot box covered by a hard occluder 0.5 to 12 px in front of the foot), elevation steps over 6 px between pixels 2 px apart, anchors (spawn, portals, actors, seat approach points) off walkable ground. Components of 80 px or more apart from the main one are a warning (`--strict` fails them). Overlay: green walkable with SDF contours, teal canopy, amber hard occluders, magenta leaks, yellow cliffs, red anchors.
- Hard occluders need their foot depth at the front of their blocked footprint, at least 12 px ahead of any walkable floor behind them; otherwise the leak check fires on legitimate rear occlusion.

## 5. Engine wiring

Ports and their checks: `references/engine-adapters.md`. Water shader on the scene quad (base = `base_clean.png`, plus `water.png`, directions set to the scene); occlusion shader on every actor (`depth.png`, `actor_depth = y_foot + elev_z` every frame); walk queries from `walk.png`. Then the real build: stepped cadence visible, 0 console or engine errors, frame time on the target device.

## Image generators

No step here calls an image generator. Scene art and greyboxes come from `pixel-scene-craft` (its generator contracts, `paid-spend` (ops-and-platform pack) and `look-change` apply there; harness and tool map: `../pixel-character-craft/references/image-generators.md`). Never ask an image model for water, walk or depth layers or for the clean base: model output is resampled and anti-aliased, which breaks the type ranges and SDF steps (`check-water` and `qa_walk_depth.py` reject it).

## Web canvas notes

- Recompute water into an offscreen buffer only when the stepped tick changes (7 to 9 updates per second), and turn off any older sparkle or line water effects once the water map is loaded.
- Keep the canvas full-window at every camera zoom preset, nearest-neighbour scaled; check that no HUD element is clipped at both a large and a small desktop viewport.
