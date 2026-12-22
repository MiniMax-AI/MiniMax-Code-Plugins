<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, anti-shoebox-and-scale.md (upstream references folder), blender-greybox-handoff.md (upstream references folder) and v62-studio-production-gates.md (upstream references folder). Licence notice: NOTICE.md in this skill's folder. -->
# Greybox authoring (any 3D tool)

A greybox is the hard-surface truth the generator copies: architecture, exact 2:1 sightlines and walkable layout. It is not where foliage or surface texture comes from. The camera and map contract are in `scene-contract.md`; per-tool export is in `engine-adapters.md`.

## World scale

| Tier | Scene | Canvas | Player height | Split | Clearance |
| :--- | :--- | :--- | :--- | :--- | :--- |
| S | single-screen street | 640x360 | 32-35 px | architecture 55%, street and flora 45% | sidewalk >= 55 px |
| M | spacious shop interior | 640x360 | 33-36 px | interior floor 80-85%, bottom exterior strip 15% | main hall >= 55 px, aisles >= 36 px |
| L | large hub or shop | 960x540 or 1280x720 | 56-59 px (32 ortho px/m) | interior 85-90%, multi-zone and split level | main hall >= 70 px |
| XL | continuous high street | modular 1280x720 or 1024x640 blocks | constant | buildings plus plazas and bridges | sidewalk >= 60 px |

Doors 1.1-1.25x character height; counters at waist or chest; seats at knee; secondary aisles >= 36 px.

## Five anti-shoebox rules
1. **Break the box:** at least one outward projection (bay window, porch, conservatory) and one inward step (recessed door, pocket courtyard, L-wing).
2. **Three or more wall heights:** stepped back walls, mid-height dividers or arches, foreground cutaway piers that dip at sills instead of one flat cut.
3. **Two or three floor levels:** a split-level mezzanine (+14-18 px via 3-4 wide steps), sunken lounge, basement area with railings, stepped corners or a bridge drop.
4. **Real wall relief:** deep window reveals, pilasters, chimney breasts, shelves set into thick walls, overhanging cornices.
5. **One organic break:** a 45 deg chamfer, octagonal bay, arch or curved planter.

## Modelling rules
- No blank wall span wider than about 40 px; cutaway wall tops get stepped capstones or timber beams with corner posts.
- Foliage: model only pots, planter boxes, tree pits and trunk footprints. Street trees stay out of the greybox entirely (canopy pixels = 0): an empty stone-rimmed soil pit plus a trunk collision cylinder, with the anchor listed in `06_scene_meta.json` trees. 1:1 tree sprites are Y-sorted onto the pits later. Rooftops get low planters, never faceted blobs.
- No cloned prop rows: mix table shapes, jitter chair yaw 10-20 deg, leave 15-20% shelf space, vary placeholder volumes; frames as outer volume only.
- Glass: crisp frames and muntins, no translucent fog planes.
- Lighting for the colour pass: upper-left sun at 30-38 deg elevation, warm-cream sunlit planes, cool lavender or indigo shadows 1.5-2 value steps darker, dark value anchors (teal, walnut, slate iron, terracotta). Ground stays cool-neutral grey.
- No characters, UI or text.

## Intake checklist (greybox from any tool)
1. Projection: verticals vertical, ground diagonals exactly 2:1 (`scene_maps.py camera` numbers; the three.js and Godot checks in `engine-adapters.md` print them from the real camera). Normalise to the logical canvas without stretching.
2. Paired scenes: doorway side, step count, bay position, mullion rhythm, siding colour and street edge match the other scene.
3. Playable space: no foreground wall, pillar or arch hides focal props or narrows a route below 36 px.
4. Entry path: raw clay or muddy colours go through G-BLOCKOUT first; a colour-blocked render goes straight to C0.
5. Record three fixed logical checkpoint boxes (x, y, w, h) per scene before C0 and compare them after every stage.
6. Run the pre-paint structural audit in `workflow.md` (stage 0).

## Blender checklist (not run here)
- Camera: Orthographic, rotation X = 60 deg (90 - 30 elevation), Z = 45 deg, Y = 0; Orthographic Scale = logical width / ppm (20 m for 640 px at 32 ppm, sensor fit Horizontal); resolution = logical size at 100%.
- Output: PNG, RGB(A), 8 bit, no compression artefacts; colour pass with Standard view transform (not Filmic or AgX) so map passes keep exact values.
- Map passes: render each pass from flat emission materials (one value per mesh, Emission strength 1, no lights affecting it), or with Cryptomatte/ID masks composited to the encodings in `scene-contract.md`. Disable anti-aliasing for map passes (Film > Filter Size 0.01 in Cycles, or render at the logical size with no AA in EEVEE).
- Verify with `python3 scripts/scene_maps.py check-maps --maps-dir <maps>`.
