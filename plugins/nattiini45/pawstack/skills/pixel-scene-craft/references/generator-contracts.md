<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, mode-greybox-prompts.md (upstream references folder), mode-pure2d-prompts.md (upstream references folder) and lossless-525x-reforge-and-extract.md (upstream references folder). Licence notice: NOTICE.md in this skill's folder. -->
# Generator contracts

Upstream ran every step below on Nano Banana 3 (NB3). Here each step is a contract any image generator can fill: the harness tool, inputs, request, pixel constraints and the deterministic gate the output must pass before use. Which tool each harness has, and the generic generator rules: `../pixel-character-craft/references/image-generators.md`.

Every call: quote count x cost and get the go through `paid-spend` (ops-and-platform pack); a new look goes through `look-change` (two or three cheap variants, owner picks). Never generate silently, never loop retries (one retry after 15 s on HTTP 503, none on 429). Save each output under `raw/` with the contract ID in the name. Prompts below keep upstream substance in neutral wording; fill the `<...>` slots and keep the rest.

Shared constraints for every scene contract:
- Pixel grid: one logical grid (256x144 tiles drawn as 5x5-ish square blocks at 1344x756; 200x200 patches at 1000x1000), no anti-aliasing, no blur, no pure #000000.
- Ink: unified 1 px dark structural outline on architecture and props (#241d22 or #2a1b24), #19321f on foliage; flat 3-4 tone clusters, no smooth gradients.
- Ground: cool-neutral grey limestone pavers (about RGB 178,175,170 sunlit, cool slate shadows), soft low-contrast mortar, no black borders on paving. Never the words warm honey, golden, amber, warm sunlit beige or ochre stone for ground.
- Trees: circular stone tree pits stay empty brown soil; tree sprites are composited later.
- No people, UI or readable text.
- Tested on: upstream claim, NB3 only, not re-run here. Every other provider: not run.

### G-BLOCKOUT: colour blockout of a raw greybox (mode A stage 1)
- **Inputs:** Image 1 = greybox colour render normalised to 1344x756; optional Image 2 = the project's locked master swatch (palette lock for scene 2+).
- **Request:** 1344x756, 16:9, paint over in place.
```text
Paint over Image 1 in place as a clean storybook 2:1 isometric colour blockout (not pixel art
yet, not photoreal). Keep Image 1's orthographic camera, crop, wall heights, arches, recesses,
stairs, windows, doors, furniture footprints and walking routes exactly at (+0,+0).
Neutral morning daylight with cool-slate diagonal shadows; no black shadows, no heavy ambient
occlusion, no baked sunset tint. Dark anchors so buildings read: <palette, e.g. deep teal
timber, terracotta brick, walnut, charcoal iron, cream mouldings, brass accents>.
Walkable ground: cool-neutral grey limestone pavers. Tree pits empty. No new clutter.
No people, no vehicles unless modelled, no UI, no text. 16:9.
```
- **Pixel constraints:** none yet (not pixel art); colours become `01_color.png` input for init.
- **Gate:** downsample to the logical canvas, then `python3 scripts/audit_map_completeness.py --master blockout.png --maps-dir maps --out-dir audit_blockout --max-rb 18 --max-delta-rb 15` (ground drift and pure black, exit 0). Alignment: 50% overlay on `maps/01_color.png`, checked by eye (no script).
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.

### G-C0: master style swatch (mode A stage 2, pilot gate)
- **Inputs:** Image 1 = `work/C0/guide_1344x756.png`; Image 2 = a 5.25x nearest-upscaled hand-pixelled craft swatch for brushwork only (first scene) or the project's locked `master_swatch_5.25x_point.png` / cool-grey road twin (later scenes).
- **Request:** 1344x756, 16:9, same layout as Image 1.
```text
Turn Image 1 into crisp hand-pixelled 2:1 isometric RPG pixel art on an exact 256x144 logical
grid (square blocks across 1344x756), matching Image 2's block size, 1 px dark structural
outlines (#241d22 / #2a1b24), flat 3-4 shade clusters and material brushwork, while keeping
Image 1's architecture, layout and colours at (+0,+0).
1. No shift on hard surfaces: <list landmarks, furniture, doors, windows, continuity cues>.
   Tree pits stay empty soil; window boxes and planters airy with #19321f leaf outlines.
2. Every architectural edge, roof course, pillar, counter rim, lamp, vehicle, bench, stall and
   pot gets the 1 px dark outline. Walkable ground: cool-neutral grey limestone, low-contrast
   mortar, no black paving borders. Stepped 3-4 tone clusters, crisp 1 px glass highlights.
3. One 256x144 grid, no anti-aliasing, no blur, no pure black, no plastic sheen.
No people, no text, no UI. 16:9.
```
- **Pixel constraints:** shared constraints; sunlit ground R-B <= 15.
- **Gate:** `python3 scripts/domino_v52.py commit --work work --tile C0 --raw raw/C0.png --max-shift 3 [--extract median]` exit 0 (C0 has no neighbour, so its shift is measured against the guide), then owner approval at 300% (`look-change`) before any other tile.
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.

### G-TILE: overlapping domino tile (mode A stage 3, T1..Tn)
- **Inputs:** Image 1 = `work/<T>/guide_1344x756.png` (finished pixels on the locked overlap, guide elsewhere); Image 2 = locked master swatch (architecture rows) or cool-grey road twin (street, plaza, bridge, water rows); optional Image 3 = prop craft sheet (vehicle, stall, boat).
- **Request:** 1344x756, 16:9.
```text
Re-pixelise Image 1 into crisp hand-pixelled 2:1 isometric RPG pixel art on an exact 256x144
logical grid, matching Image 2's block size, 1 px #241d22 outlines, 3-4 shade clusters and
lighting.
1. No shift, no zoom: the <anchor band, e.g. "left 64 px" or "top 36 px and left 48 px"> of
   Image 1 is finished pixel art; keep its pixels, alignment and ground/wall palette so it
   composites back at (+0,+0) with no seam.
2. Match the locked border's cool-neutral grey limestone exactly (R-B <= 15); no warm drift.
3. Forge in the unfinished zone: <every surface, shopfront, vehicle, stall, bridge arch, water
   ripple and cast shadow there>. Tree pits empty; rooftop planters low.
No people, no text, no blur, no pure black. 16:9.
```
- **Pixel constraints:** shared constraints; the anchor band must survive unchanged.
- **Gate:** `python3 scripts/domino_v52.py commit --work work --tile <T> --raw raw/<T>.png --max-shift 3` exit 0 (shift (+0,+0), overlap MAE < 12, pure black 0, MAD < 1.5 with `--extract median`). After all tiles: restitch and `audit_map_completeness.py` exit 0.
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.

### G-STORY, G-FIX, G-FOLIAGE: local passes on a finished master (mode A stage 4)
- **Inputs:** Image 1 = `bridge/guide_1344x756.png` from `domino_v52.py bridge-guide --master <m> --base-guide <m> --ox X --oy Y --patch-roi <area to change> --out-dir bridge` (a 256x144 window of the finished master); G-FIX adds Image 2 = master swatch or a nearest-upscaled crop of the sibling asset to match.
- **Request:** 1344x756, 16:9, same window.
```text
G-STORY: Keep this 2:1 isometric pixel scene intact at (+0,+0) on the same 256x144 grid. Add
only a few subtle signs of an activity that just happened, chosen from the place's purpose:
<e.g. a cup and pastry on a saucer, a folded notebook, a tote against a chair leg, 2-3 petals>.
Use existing surfaces, keep routes clear, change nothing else. No people, signs, text or logos.

G-FIX: Edit only <exact element> so it matches <the fix / Image 2's sibling asset> on the same
256x144 grid. Keep everything else in Image 1 identical at (+0,+0).

G-FOLIAGE: On the same 256x144 grid, keep walls, chairs, table rims, pots and paving fixed at
(+0,+0). Turn stiff window boxes, herb pots or vines into airy asymmetric leaf clusters with
#19321f outlines (street-tree pits stay empty), and vary repeated tabletops naturally.
16:9 for all three.
```
- **Pixel constraints:** shared constraints; outside the ROI nothing may move.
- **Gate:** `python3 scripts/domino_v52.py bridge-apply --master <m> --bridge-dir bridge --raw raw/<id>.png --out <new>` exit 0 (shift (+0,+0), anchor MAE < 2.5), then `audit_map_completeness.py` exit 0.
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.

### G-PATCH: 1:1 surgical micro-patch (modes A and C)
- **Inputs:** Image 1 only = `patch/guide_1000x1000.png` from `domino_v52.py patch-guide --master <m> --x X --y Y --size 200 --out-dir patch`.
- **Request:** 1000x1000, 1:1.
```text
Make a 1:1 surgical pixel-art edit on this reference (crisp 2:1 isometric pixel art, exact 5x5
block alignment, no blur, no drift). Keep every outer framing element identical in position,
scale, outline and colour: <surrounding building edges, lamps, roof ridges, balconies, ground
border>. Change only the central target: <exact removal or replacement, e.g. replace floating
pots on the ledge with climbing ivy and rose vines across the wall, no pots>. Match 1 px
outlines (#241d22 architecture, #19321f foliage), 3-4 shade clusters, no pure black. 1:1.
```
- **Pixel constraints:** 200x200 logical grid at 5x; outer frame unchanged.
- **Gate:** `python3 scripts/domino_v52.py patch-apply --master <m> --patch-dir patch --raw raw/patch.png --roi x0,y0,x1,y1 --out <new>` exit 0 (median extraction, shift (+0,+0), outer MAE < 2.0; splices only pixels that differ by > 14 inside the ROI, grown by 1 px), then `audit_map_completeness.py` exit 0.
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.

### G-BRIDGE: seam bridge (mode A stage 4)
- **Inputs:** Image 1 = `bridge/guide_1344x756.png` from `domino_v52.py bridge-guide` with `--base-guide work/base_guide.png` (outer ring from the master, ROI from the greybox); Image 2 = cool-grey road twin or master swatch.
- **Request:** 1344x756, 16:9.
```text
Bridge only the central greybox patch of Image 1 into crisp 2:1 isometric pixel art on the
exact 256x144 grid, matching Image 2 and the finished border of Image 1 with no visible seam.
1. Every pixel outside the central rectangle is final; keep it identical at (+0,+0).
2. Turn only the patch into matching cool-neutral grey pavers / curb / <exact new prop, e.g. a
   dark iron bus-stop post with a round teal sign and cream timetable plate>, with the same
   1 px #241d22 outlines, mortar pitch, shadow colour and grey tone; no remnants of old props.
No people, no blur, no pure black. 16:9.
```
- **Pixel constraints:** shared constraints.
- **Gate:** `python3 scripts/domino_v52.py bridge-apply --master <m> --bridge-dir bridge --raw raw/bridge.png --out <new>` exit 0 (shift (+0,+0), anchor MAE < 2.5), then `audit_map_completeness.py` exit 0.
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.

### G-SHELL and G-SHELL-INTERIOR: mode B step-1 shell
- **Inputs:** Image 1 = reference layout 640x360 nearest-upscaled to 1344x756; Image 2 = finished target-worldview benchmark (1920x1080 or 1344x756).
- **Request:** 16:9.
```text
G-SHELL: Turn Image 1 (a 2:1 isometric 640x360 pixel-art scene) into an authentic <target
worldview and scene name>. Remove every source-culture cliche (<list them>), all characters
and animals, weather overlays and UI, and match Image 2's palette, roofs, stonework, ground
foliage and 640x360 hand-pixelled craft. Keep Image 1's camera and walkable path flow.
Zone by zone: <main architecture -> replacement>; <boundaries, fences, paving -> replacement>;
<hero props and flora -> replacement>; <woods or water -> replacement>. Crisp 1 px dark
outlines, 3-4 tone flat shading, no blur, no text, no borders. 16:9.

G-SHELL-INTERIOR: Convert Image 1 into an empty <target worldview> cutaway interior shell
matching Image 2's palette, walls, wainscoting and exterior roofs. Remove all furniture, rugs,
props and characters; leave the bare sunlit and shaded floor, sunbeams and wall shadows
intact. Keep wall geometry, arches and floor perspective at (+0,+0).
```
- **Pixel constraints:** 640x360 craft; downsampled to 640x360 before tiling.
- **Gate:** `python3 scripts/domino_tile_tools.py grid --src raw/shell.png --out-640 shell_640.png --out-grid shell_grid.png`, then `python3 scripts/audit_map_completeness.py --master shell_640.png --out-dir audit_shell` exit 0 (pure black, global seams); worldview purge checked by eye on the grid.
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.

### G-TILE-2D: mode B chained tile (and interior prop birth)
- **Inputs:** Image 1 = hybrid guide from `domino_tile_tools.py hybrid-guide` (nearest on finished overlap, smooth on the raw shell); Image 2 = 5.25x craft twin for the tile's main material (roofs, stone, water, pine, interior furniture).
- **Request:** 1344x756, 16:9.
```text
Re-pixelise Image 1 into crisp hand-pixelled 2:1 isometric pixel art on an exact 256x144 grid,
matching Image 2's block size, 1 px dark outlines and material craft.
1. No shift, no zoom: the <finished overlap, e.g. "top 25% and rightmost 28%"> is finished
   pixel art; keep its pixels and palette so it composites back at (+0,+0) with no seam.
2. Forge: <every element in the unfinished part>. Ground, grass, stone and water hues stay
   consistent across tile borders. Interiors: place <props> directly on the existing floor
   with correct 2:1 footprints and 1-2 px contact shadows; leave walls and open floor alone.
No characters, no text, no blur.
```
- **Pixel constraints:** shared constraints.
- **Gate:** `python3 scripts/domino_tile_tools.py verify-composite --canvas <current 640> --tile-raw raw/<T>.png --tile-256 <T>_256.png --x0 X --y0 Y --out <next 640>` exit 0 (shift (+0,+0); nothing written otherwise); after T9 `domino_tile_tools.py seam-audit` and `audit_map_completeness.py` exit 0.
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.

### G-PROP: in-context prop replacement (mode C)
- **Inputs:** Image 1 = a 256x144 window around one or two furniture groups with the 32 ortho px/m replacement composited in at 256x144, nearest-upscaled to 1344x756 (`bridge-guide --base-guide <staging master with the new props composited> --patch-roi <prop envelope>`); Image 2 = the zone's 5.25x craft twin.
- **Request:** 1344x756, 16:9.
```text
Repaint only the new <props> in Image 1 as crisp 2:1 isometric pixel art on the same 256x144
grid, each with an unbroken 1 px #2b171b outline and 3-4 tone flat shading. Floors, rugs and
walls stay soft, outline-free and unchanged at (+0,+0). Glass gets crisp 1-block edges, no
milky haze; few bold items instead of noisy micro-dots; wide clean wood panels instead of
1 px pinstripes. No people, no text, no pure black. 16:9.
```
- **Pixel constraints:** shared constraints; the prop envelope extends 6-8 px past the greybox silhouette.
- **Gate:** `domino_v52.py bridge-apply` exit 0, then the Mode C layer gate `python3 scripts/domino_v52.py verify-layers --master <ro.png> --working <staging.png> --manifest <manifest> --sha-json <lock>` exit 0 and `audit_map_completeness.py` exit 0.
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.

### G-SHEET: sprite or tree sheet on chroma green
- **Inputs:** style reference (master swatch); list of sprite IDs; grid (320x180 for props, 448x252 for trees) with cols x rows slots.
- **Request:** 16:9 sheet whose size is a 5x-ish multiple of the grid, background flat #38c878 (or #FF00FF where green collides).
```text
A <cols>x<rows> sheet of separate 2:1 isometric pixel-art <props or trees>, one per slot in
this order: <ids>. Flat #38c878 background, nothing touching slot edges, 1 px dark outlines
(#19321f on foliage), 3-4 tone clusters, no anti-aliasing, no shadows on the background.
```
- **Pixel constraints:** virtual grid as requested; no chroma colour inside sprites.
- **Gate:** `python3 scripts/asset_extractor_v2.py extract-sheet --raw raw/sheet.png --grid 320x180 --cols C --rows R --names a,b,... --out-dir sprites` exit 0 (binary alpha, no fringe, no trapped chroma, no pure black per sprite).
- **Tested on:** upstream claim, NB3 only, not re-run here; other providers not run.
