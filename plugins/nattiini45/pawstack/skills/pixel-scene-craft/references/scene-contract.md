<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, v62-studio-production-gates.md (upstream references folder), lossless-525x-reforge-and-extract.md (upstream references folder) and the scripts/ docstrings. Licence notice: NOTICE.md in this skill's folder. -->
# Scene contract: camera, tiles, maps, thresholds

Engine-neutral numbers every step and every engine adapter shares. `python3 scripts/scene_maps.py camera --width W --height H --ppm P` prints the values below for any canvas, including the per-engine camera settings, and exits 1 when the projection is not exactly 2:1.

## 1. Camera

| Parameter | Value |
| :--- | :--- |
| Projection | orthographic (no perspective) |
| Azimuth (yaw) | 45.0 deg |
| Elevation (pitch down) | 30.0 deg, not 35.264 (true isometric). sin 30 = 0.5 gives exactly 2 px across per 1 px down |
| Scale | 32 ortho px/m (24 for compact 640x360 scenes): frustum half extents = (W/2)/ppm by (H/2)/ppm metres |
| Camera position | any distance d along (cos30 sin45, sin30, cos30 cos45), looking at the origin; three.js form (d, d*sqrt(2/3), d) |
| World axis on screen at 32 ppm | +X = (+22.627, +11.314) px, +Z = (-22.627, +11.314) px, 1 m up = 27.713 px |
| Character | 1.78 m sprite drawn at 1.78 x ppm = 57 px tall at 32 ppm (sprite convention; a vertical 1.78 m pole renders 49 px) |
| Gate | iso ratio 2.000000 on both ground axes, axis error < 0.001 px |

Never stretch a non-2:1 render to fit; fix the camera.

## 2. Scale ladder

| Tier | Logical canvas | 256x144 tiles | Use |
| :--- | :--- | :---: | :--- |
| 1, start here | 640x360 | 9 (3x3) | first style test, one shopfront, courtyard or room |
| 2 | 960x540 | 25 (5x5) | street segment or multi-room hub after tier 1 passes |
| 3 | 1280x720 | 42 (6x7) | full district; even/odd wavefront |
| 4 | N x 1280x720 with a 192x720 shared corridor | 42 per zone | connected zones; zone K+1 grows from zone K's frozen right 192 px |

Character height stays constant across the world; rooms and maps change size, never props or characters. Upstream wall-clock claims (NB3 only, not re-run here): tier 1 about 3-5 min.

## 3. Domino tile grid

- Logical tile 256x144, generated at 5.25x = 1344x756 (16:9). Extraction is a Box downsample to 256x144, or a phase-locked 3x3 median for JPEG outputs (`--extract median`).
- Tile origins per axis: if the canvas fits one tile, [0]; else step = span - min_overlap (48 px across, 36 px down), n = ceil((total - span) / step) + 1, origins spread evenly from 0 to total - span. 640x360 gives x = 0, 192, 384 and y = 0, 108, 216.
- Order: C0 is the tile nearest the canvas centre, then T1, T2 ... outward by distance (`plan.json` in the work dir).
- Guides: locked canvas pixels replace the base guide inside the tile after the locked area is eroded by 12 px (eroded-margin rule), then the 256x144 crop is upscaled nearest-neighbour to 1344x756.
- Commit writes only not-yet-locked pixels, then locks the whole tile rectangle. Restitch rebuilds the master from every committed tile with minimum-cost dynamic-programming seams kept at least `--margin` (12) px inside each overlap.
- Wavefront (tier 3): rows at oy = 0, 96, 192 ... 576. Wave 1 paints even rows in parallel (48 px gaps, no overlap), wave 2 the odd rows with top and bottom already locked. Workers share one work dir; `domino_v52.py` holds `<work>/.domino.lock` for every write.
- Multi-zone corridor: copy zone K's frozen `[:, W-192:W]` into zone K+1's `working_canvas.png[:, 0:192]` and set `locked_mask.png[:, 0:192] = 255` before C0. Restitch rebuilds from tiles, so re-paste the corridor into the restitched master and re-audit (upstream limitation, kept).

Mode B (pure 2D, 640x360) uses a fixed chain: right column x=384 (T1 y=0, T2 y=108, T3 y=216), centre x=184 with 56 px overlap (T4 y=144, T5 y=0, T6 y=216, L-anchored), left x=0 with 72 px overlap (T7 y=0, T8 y=108 and T9 y=216, L-anchored).

## 4. Map contract (greybox exports, all at the logical canvas size)

| File | Encoding |
| :--- | :--- |
| `01_color.png` | RGB colour render (neutral daylight, cool-grey ground) |
| `02_hard_mask.png` | 255 = hard architecture and props kept sharp, 0 = ground, water, organic |
| `05_walk_nav.png` | R = 128 + 2 x signed distance in px (>= 128 walkable), G = elevation px x 4, B = surface id: 40 wood, 80 sand, 120 stairs, 160 dirt, 200 stone, 240 swash, 0 none |
| `05_depth16.png` | RGBA. Occluders: D = R x 256 + B (sort key, foot-line screen row, 1..65535), G = tag (0 solid, 128 overhead canopy with 2x2 Bayer x-ray, 255 ankle foliage), A = 255. Everything else RGBA = 0 |
| `06_water_map.png` | R > 0 = water (value = water zone), 0 = dry |
| `06_scene_meta.json` | logical size, ortho_px_per_m, camera {azimuth_deg 45, elevation_deg 30}, sanity gates, seats, trees (pit anchors), interacts |

The runtime layers of `pixel-water-and-25d-layers` use another depth encoding (D = 2R + (B >= 128), max 510): convert with its `pixel_layer_utils.py from-scene`, never load `05_depth16.png` into its shaders directly. `05_walk_nav.png` already matches its `walk.png`.

`scene_maps.py encode-walk` turns a raw walk pass (R >= 128 walkable, G, B as above) into the SDF form; `scene_maps.py check-maps` validates sizes, binary hard mask, surface ids, depth alpha, tags and D > 0, and the camera in the meta file.

## 5. Thresholds (scripts enforce these; exit 1 on failure)

| Gate | Threshold | Script |
| :--- | :--- | :--- |
| Tile alignment | shift (+0,+0) within --max-shift 3; a tile with no locked neighbour (C0) is measured against its guide on normalised luminance | `domino_v52.py commit` |
| Tile overlap agreement | overlap MAE < 12 | `domino_v52.py commit` |
| Pure black | 0 px of #000000 | commit, audit, qa |
| Grid crispness (median extraction) | intra-cell MAD < 1.5 | `domino_v52.py commit` |
| Seam bridge | shift (+0,+0), anchor MAE < 2.5 | `domino_v52.py bridge-apply` |
| 1:1 surgical patch | shift (+0,+0), outer MAE < 2.0, diff threshold 14 | `domino_v52.py patch-apply` |
| Ground chromatic drift | sunlit stone R-B <= 18 per region of a 4x3 grid, spread <= 15 | `audit_map_completeness.py` |
| Global seams | no row whose gradient is > 1.5x its 6-row neighbourhood and > 6 | `audit_map_completeness.py` |
| Missing prop / ghost remnant | 0 flagged blobs (D > 0 props invisible in the master; dark or saturated blobs >= 18 px on open stone) | `audit_map_completeness.py` |
| Release seams | no global row ratio >= 1.75 | `qa_scene_audit.py` (`domino_v52.py scan-seams` at 1.5) |
| Locked master | SHA-256 equals the lock file | `qa_scene_audit.py --sha-json` |
| Water underbed | 0 dry pixels changed | `scene_maps.py underbed`, `qa_scene_audit.py --underbed` |
| Sprites | alpha in {0,255}, 0 chroma fringe, 0 trapped chroma, 0 pure black | `asset_extractor_v2.py audit-dir` |
| Ground tiles | exactly 64x64 (`--tile-size`), wrap MAE ratio <= 2.2 or wrap MAE <= 5.5 each axis | `asset_extractor_v2.py verify-tiles` |
| Mode C layers | layers over the read-only master rebuild the working master with MAE 0 | `domino_v52.py verify-layers` |
| Cool-grey road twin source | R-B <= 12 | by eye on the chosen crop (no script) |
| Crispness at 500% | within-5x5 std < 18, p92 edge >= 82 | upstream manual check, no script here |
