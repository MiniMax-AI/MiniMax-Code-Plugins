<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-character-craft at 519beae, SKILL.md and engine-import-guide.md (upstream references folder). Licence notice: NOTICE.md in this skill's folder. -->
# Pixel character workflow (engine- and generator-neutral)

Every step below names the deterministic script that gates it. Generation steps are contracts in `references/generator-contracts.md`; any image generator can fill them (`references/image-generators.md`). Engine import: `references/engine-adapters.md`.

## 1. Pick mode, archetype, starting point, scope

Ask these four before any generation, then decide the pilot:

| Mode (`--perspective`) | Directions generated | Mirrored | Rows in the sheet |
|---|---|---|---|
| `iso8` humanoid, 2:1 isometric | S, SE, E, NE, N | NW from NE, W from E, SW from SE | 0 S, 1 SE, 2 E, 3 NE, 4 N, 5 NW, 6 W, 7 SW |
| `topdown4` humanoid, 3/4 top-down | S, E, N | W from E | 0 S, 1 E, 2 N, 3 W |
| `side2` side-scroller chibi | R | L from R | 0 R, 1 L |
| `quad_iso8` four-legged creature | S, SE, E, NE, N | as `iso8` | as `iso8` |
| `action2` / `action4` NPC action (`--archetype action_64`, a `studio_64` body on the 128x72 action card grid) | SE (+ NE) | SW (+ NW) | 0 SE, 1 SW (, 2 NE, 3 NW) |

| Archetype | Cell | Character height | Foot row (pivot y) | Mannequin card grid (1x4 / 2x4) |
|---|---|---|---|---|
| `chibi_32` | 32 | 22-26 px, ~1.8 heads | 27 | 96x54 / 104x78 |
| `cozy_48` | 48 | 33-39 px, ~2.2 heads | 40 | 128x72 / 140x105 |
| `studio_64` | 64 | 54-59 px, ~2.7 heads | 58 | 160x90 / 180x135 |
| `heroic_128` | 128 | 84-91 px, ~3.7 heads | 110 | 256x144 (two 1x4 halves h0 + h1) |
| `side_chibi_64` | 64 | 54-58 px, ~1.8 heads | 59 in extracted strips (58 in the mannequin sheets) | 192x108 |
| `quad_pet_64` | 64 | 31-44 px, per species | 51 | 200x150 (2x4) |

Pivot x is the cell centre. Starting point: the owner's own character art, a text design, a style master the owner supplies, or a bundled CC0 style starter: 12 humanoid (chibi_32, cozy_48, studio_64, heroic_128 in Japanese urban, Eastern xianxia and Western fantasy), 2 extra studio_64 xianxia and 3 quadruped pets, each as a sprite (`starters/<archetype>/<style>_starter.png`, pets `starters/quad_pet_64/<species>_1x.png`) plus its `_nb3_card.png` restyle card; `starters/showcase_style_starters_4x3.png` shows them all. `starters/STARTER_CATALOG.json` lists them with the restyle prompt upstream used (NB3 only, upstream claim). They come from upstream's `starters/` under the CC0 grant in the Pixel Barista index LICENSE.

Upstream call counts (NB3 only, upstream claim, not re-run here): pilot = 1 design image + 1 direction; full `iso8`/`quad_iso8` cycle = 5 sheets; `topdown4` = 3; `side2` = 1; one NPC action = 1-2.

## 2. Build the mannequins (once per project)

`python3 scripts/mannequins.py build --out <project>/pixel_chars/_rig` writes `mannequins/<archetype>/<mode>/{idle,walk,run}.png`, the `cards/ref2_<cycle>_<DIR>_2x4.png` / `_h0` / `_h1` / `_R_1x4` pose cards, `side_chibi_64/side2/cards/ref_pose_idle_R.png`, the four quadruped presets (`cat_chibi`, `dog_shiba`, `teacup_piggy`, `fox_spirit`, each with `ref1_pose_SE.png`), the 14 NPC action cards, both catalogs and the 37 `starters/` files, then checks every mannequin pixel and every starter's sha256 against the pinned CC0 set (exit 1 on any difference). About 1 minute and 9 MB. `--set starters` (or `actions`) alone needs only the standard library. Custom creature: `python3 scripts/build_quad_mannequins.py --preset dog_shiba --name corgi --leg-length 0.65 --body-length 1.12 --tail-scale 0.55 --out-dir <rig dir>` (sliders: head-scale, body-length, body-chub, leg-length, muzzle-scale, ear-scale, tail-scale; exit 1 when a frame touches the cell border).

Card colours code the limbs: bright silver = character's right arm/leg and chest, deep slate = left arm/leg, mid grey = head and waist, charcoal = 1 px outline; background `#FF00FF`.

## 3. Generate, extract, gate (per direction)

1. Design reference (`G-REF1`), owner approves it (`look-change`).
2. Pilot direction: SE (`iso8`, `quad_iso8`), S (`topdown4`), R (`side2`) with `G-SHEET`. Extract and gate:
   `python3 scripts/extract_strip.py --input raw/<char>_SE_2x4.png --archetype studio_64 --output strips/<char>_SE_2x4.png`
   Exit 1 on an empty frame, a frame on the cell border (quadrupeds), `leak_pct` > 2.5 or `var_score` > 3.0 (mixels or blur: the generator did not follow the block grid). Owner approves the pilot before the remaining directions.
3. Remaining directions; back views (N, NE, NW) show no face.
4. Optional per-strip stabiliser: `python3 scripts/stabilize_strip.py --input <strip> --output <strip_stable>` (`--lock-head` only for oversized hats on 32/48 px; it freezes the head on 64 px and up). Exit 1 on empty or clipped frames or a floating foot.

## 4. Assemble, mirror, export

`python3 scripts/assemble_sheet.py --perspective iso8 --archetype studio_64 --input-dir strips --prefix <char> --output out/<char>_walk.png --emit-meta`
reads `<prefix>_<DIR>_2x4.png` (8 frames) or `<prefix>_<DIR>_h0.png` + `_h1.png` (4 + 4) per generated direction, mirrors the rest, writes the sheet and `<char>_walk.meta.json`, exits 1 when sheet QC fails (empty or clipped frames, floating foot) and 2 when a strip is missing. Then
`python3 scripts/sheet_atlas.py out/<char>_walk.meta.json --cycle walk`
writes `out/<char>_walk.atlas.json` (TexturePacker JSON Hash with Aseprite-style `frameTags`, per-frame pivot and duration, and a `pixelArt` block). It exits 1 when the PNG size does not match the grid.

Why this format: PNG is lossless and every engine imports it; JSON Hash is the de facto atlas format that Phaser and PixiJS load natively and that Aseprite/TexturePacker importers bring into Godot, Unity and Unreal; the extra fields are ignored by readers that do not know them.

## 5. Playback

| Cycle | Frames | Frame time |
|---|---|---|
| walk | 8 | 100-125 ms (8-10 fps) |
| run | 8 | 77-91 ms (11-13 fps) |
| idle | 8 | 143-200 ms (5-7 fps) |
| NPC action | 4 | 167-250 ms (4-6 fps) |
| `side2` walk / run / idle / jump | 4 | 180 / 115-125 / 167-250 / 167-250 ms (jump does not loop) |
| `quad_iso8` walk | 8 | 115 ms |

## 6. Faults and fixes

| Symptom | Signal | Fix |
|---|---|---|
| Fine sub-pixels, blur, halo | `leak_pct` > 2.5 or `var_score` > 3.0 | state the block grid and head width in blocks; regenerate |
| Face on back views | look | "back view only, no eyes or face" and drop front-view adjectives |
| Neighbour frame sliver | coloured dot on a cell edge | the extractor drops slivers under 12 % of the edge; widen the magenta gap |
| Loop jump between F4 and F5 (`h0`/`h1`) | look | pass the approved `h0` output as the first reference for `h1`, or state the opposite stride |
| Magenta or pink outfit lost to the key | missing pixels | use cyan, amber or lime accents instead of magenta |
| Hat or face boils on 32/48 px | `hatTipWobblePx` >= 1 | `--lock-head` on 32/48 px only |
| Frozen "chicken head" on 64 px and up | `neckShearSpanPx` >= 2 | drop `--lock-head`; use 2x4 single-sheet cards |
| Floating feet | `floatingFootAlert` | keep `--sym-bob` off; use 2x4 cards so all 8 frames share one ground line |
| Robe hides the legs | `minFootSpanPx` <= 8 | front slit in the hem, contrasting ankles or boots |
| `side2` front hand vanishes | look | state "both hands visible outside hair and clothes on frames 1 and 3" |
