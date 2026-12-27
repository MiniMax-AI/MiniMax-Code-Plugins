<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, lossless-525x-reforge-and-extract.md (upstream references folder). Licence notice: NOTICE.md in this skill's folder. -->
# Mode C: frozen-master prop replacement and layers

Upgrade or swap props on a finished scene with 0 bytes changed on the base master, no floor damage and no regressions in other zones.

## Canvas per tier (32 ortho px/m)
| Tier | Canvas | Tiles | Runtime rule |
| :--- | :--- | :---: | :--- |
| compact single screen | 640x360 | 9 | classic 1x screen |
| small or medium room | 960x540 | 12-16 | 1-1.5x scrolling camera |
| flagship hub | 1280x720 to 1440x900 | 18-28 | bake building plus a tight sidewalk; render outer sea or plaza procedurally |
| street district | modular 1280x720 or 1024x640 blocks | 16-24 per block | blocks share 32 ortho px/m and connect by corridor or portal |

Never bake large empty sea or plaza into one oversized master; tile count grows quadratically.

## Why nearest-neighbour guides
A smooth (Mitchell or bicubic) guide with fine-detail prompts makes generators abandon the 5.25x grid and draw half-size sub-pixels; box downsampling turns those into milky haze. Rules:
1. Composite the colour-matched prop guide at 256x144 first, then upscale the whole tile nearest-neighbour to 1344x756; pair it with a same-scale craft twin of that zone's material.
2. Floors, pavers and rugs stay soft and outline-free; every foreground prop gets an unbroken 1-block #2b171b / #2a1b24 outline and 3-4 tone clusters.
3. Glass: crisp 1-block edges, no translucent white fog; fewer, bolder items (4-6 logical px each).
4. Wide wood panels with crisp 1-block seams instead of 1 px pinstripes.

## Four-step loop
**A. Clean plate and read-only master.** New scenes: author the clean plate (floors, rugs, walls, railings, pavers, turf) apart from replaceable furniture and standalone organic props, so nothing needs erasing and tile lines never cut canopies. On large flat exteriors apply an 8-16 px low-frequency exposure feather or a minimum-cost seam on ground only. Existing maps: `domino_v52.py lock-master` the base master and work on a staging copy.

**B. In-context replace at 5.25x.** Take a 256x144 window around one or two furniture groups, keeping floors, walls and finished neighbours inside as anchors; composite the replacement at 256x144, upscale nearest-neighbour, generate G-PROP with the matching craft twin, extract with a box downsample (`domino_v52.py bridge-apply` does this and gates shift (+0,+0) and anchor MAE < 2.5). Exposure-calibrate on the anchors if needed (upstream post-MAE typically 1.3-5.2) and keep 0 pure black.

**C. Three-pass extract.**
1. Silhouette: each prop belongs to one owning tile with a 6-8 px envelope past its greybox silhouette, so a neighbour's anchor never slices chair backs; extract only the closed outlined silhouette, no floor.
2. Shadow: cast shadows are a luminance multiplier applied to the untouched read-only floor or rug, never a pasted grey disk. Where an older, wider prop peeks out, rebuild only those rim pixels from the neighbouring periodic floor pattern of the read-only master.
3. Top overlay: furniture behind a rail, handrail or branch is painted whole behind it; the rail is composited on top as its own layer (`depth_layers`).

**D. Write back by replacement mask only, export binary-alpha layers.** Write back strictly through the changed-pixel mask, never the whole 256x144 rectangle (that overwrites neighbouring zones). Group changed pixels (`working != read-only`) by zone and export each as a tight RGBA PNG with alpha in {0,255}, listed in a manifest:
```json
[
  { "id": "layer_bar", "title": "Bar", "file": "layers/layer_bar.png", "x": 918, "y": 630, "w": 253, "h": 168 }
]
```
Gate: `python3 scripts/domino_v52.py verify-layers --master <ro.png> --working <staging.png> --manifest <manifest> --sha-json <lock>` must exit 0 (MAE 0.000000, 0 differing px, 0 non-binary alpha, master SHA-256 unchanged). Sprite sheets: `asset_extractor_v2.py audit-dir --dir layers`.

## Sign-off
1. Alignment and exposure: shift (+0,+0), low calibrated MAE, 0 pure black.
2. Crispness at 500%: within-5x5 std < 18, p92 edge >= 82 (upstream studio target 94-119); manual, no script here.
3. No floor or seam damage: no bleached floor, no grey disks on rugs, no clipped chairs, no rail wedges.
4. Lossless: `domino_v52.py verify-layers` exit 0.
5. Gameplay zoom: inspect every zone live in the engine at 3.2x with 0 console errors.
6. Character parity: a 1:1 sprite standing and sitting on the new furniture lines up with unified ink weight.

## Dead ends (never repeat)
1. 512x288 wide crops plus Lanczos stretching: 4x coarser, smeared outlines. Fix proportions in 3D and forge at 256x144.
2. Algorithmic floor wiping plus magenta chroma-key furniture stickers: destroys the floor, floating stickers.
3. Re-feeding the full master repeatedly: compounding blur and drift. The master stays read-only.
4. Resetting a whole 256x144 tile during a single-zone hotfix: overwrites finished neighbours.
