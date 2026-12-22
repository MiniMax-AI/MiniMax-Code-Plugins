<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-character-craft at 519beae, prompt-templates.md (upstream references folder). Licence notice: NOTICE.md in this skill's folder. -->
# Character generator contracts

Each contract says what to send to an image generator and what the result must pass before it is used. Which tool each harness has, and how to map size and references onto it: `references/image-generators.md`. Every call is paid or metered: route it through `paid-spend` (ops-and-platform pack) and show new looks to the owner (`look-change`).

Common to all: flat `#FF00FF` background, hard square pixel blocks, no anti-aliasing, blur, gradients, ground shadow, grid lines or text, 1 px closed outline, 3-4 flat tones per material, one top-left key light. Save the raw output losslessly (PNG); if the tool only returns JPEG, keep it and expect a higher `leak_pct`.

Tested on: the prompts and numbers below are upstream's, written for Nano Banana 3 (upstream claim, NB3 only, not re-run here). Every other provider: not run.

## Face budget (insert into prompts)

| Archetype | Proportion lock | Face |
|---|---|---|
| `chibi_32` | ~1.8 heads, 23-26 blocks tall, head ~11 blocks wide | 1x2 dark eyes, optional 1 px blush; no white sclera, brows or mouth |
| `cozy_48` | ~2.2 heads, 34-37 blocks tall, head ~13 blocks wide | as `chibi_32` |
| `studio_64` | ~2.7 heads, 54-59 blocks tall, head 17-19 blocks wide | 2x3 coloured eyes with a 1 px white catchlight; no mouth line, no heavy brows |
| `heroic_128` | ~3.7 heads, 86-90 blocks tall, head ~21 blocks wide | HD pixel eyes, light brows, small mouth |
| `side_chibi_64` | ~1.8 heads, 54-58 blocks tall, head half the height | big glossy eyes with catchlights, 1-2 px closed mouth, 1 px pure black outline |

## G-REF1: character design reference

- **Inputs:** the owner's character art or text design; optionally a bundled style starter (`starters/<archetype>/<style>_starter.png`) or a style image the owner has rights to; for pose and grid, one mannequin frame (`side_chibi_64/side2/cards/ref_pose_idle_R.png`, a quadruped's `ref1_pose_SE.png`, or a single cell cropped from the archetype's `idle.png` and enlarged with nearest-neighbour; the crop is a pawstack suggestion, not run).
- **Request:** 1:1, about 1K. One character, standing, same view as the pose image.
- **Prompt skeleton:** "Pixel-art game character on a flat #FF00FF background. Keep the exact block size, head-to-body ratio, outline and shading style of the reference. Character: <role, hair, outfit, 3-4 signature colours>. <face budget>. Hard square pixels, no anti-aliasing, blur, shadow or text." Quadrupeds: "copy only the style of image 1, do not draw a human; match the species proportions and four-leg stance of image 2; ignore its grey belly band and dark-slate leg coding."
- **Gate:** owner approves the look (`look-change`). No script gate: this image is a reference, not a sprite.

## G-SHEET: 8-frame sheet on a 2x4 card (`chibi_32`, `cozy_48`, `studio_64`, `quad_pet_64`)

- **Inputs:** image 1 = approved `G-REF1`; image 2 = `cards/ref2_<cycle>_<DIR>_2x4.png` for the archetype and mode.
- **Request:** 4:3, about 2K or larger (each virtual block must cover at least 10 output pixels). Two rows of four frames, row 1 = frames 1-4, row 2 = frames 5-8 (opposite stride), in the card's slots.
- **Prompt skeleton:** "Dress all 8 grey mannequin poses in image 2 as the character in image 1, keeping every block position, limb angle and foot placement. Exactly 2 rows x 4 columns on flat #FF00FF, clean magenta gaps between frames. Match image 2's <GW>x<GH> block grid. Bright silver = character's right limbs and chest, deep slate = left limbs, mid grey = head and waist; follow the left/right swap. View: <direction>. Keep identity, palette and proportions in every frame, let head, shoulders, hair and hem move together with the walk bob. <face budget, or for N/NE/NW: back view only, no eyes or face>." Long robes: "front slit that parts over the leading knee, contrasting ankles and boots." Quadrupeds: add the pose-coding ignore line from G-REF1 and "keep the fur markings and fluffy volume of image 1".
- **Gate:** `python3 scripts/extract_strip.py --input <raw> --archetype <arch> --output <strip>` exits 0 (no empty or clipped frame, `leak_pct` <= 2.5, `var_score` <= 3.0); after all directions, `assemble_sheet.py` exits 0.

## G-STRIP: 4-frame strip on a 1x4 card (`heroic_128` h0/h1, `side_chibi_64`)

- **Inputs:** image 1 = approved `G-REF1` (for `h1`: the approved `h0` output); image 2 = `cards/ref2_<cycle>_<DIR>_h0.png`, `_h1.png` or `side_chibi_64/side2/cards/ref2_<cycle>_R_1x4.png`.
- **Request:** 16:9, about 2K or larger; one row of four frames facing the card's direction.
- **Prompt skeleton:** as G-SHEET for one row of four. `h1`: "continue the character from image 1 onto the four opposite-stride poses in image 2". `side2`: "all four frames face right; frames 1 and 3 are 1 px higher, 2 and 4 are 1 px lower; head, face and hair highlight identical in all frames; both hands visible outside hair and clothes on frames 1 and 3; 1 px pure black outline".
- **Gate:** as G-SHEET (`side_chibi_64` runs the native-pitch extractor on its own).

## G-ACTION: 4-frame NPC action (`studio_64`)

- **Inputs:** image 1 = approved `G-REF1`; image 2 = `mannequins/actions/cards/ref2_<action>.png` (SE) or `ref2_<action>_NE.png` (NE). Actions and their prop scope are listed in the built `mannequins/actions/ACTIONS_CATALOG.json`.
- **Request:** 16:9, about 2K or larger; 128x72 block grid, 4 frames.
- **Prompt skeleton:** "Dress the 4-frame grey action strip in image 2 as the character in image 1 performing <action>. Match the posture, torso tilt, knee bend and hand gesture of each frame. Prop scope none: draw only body and clothes, no chairs, tables, beds or cups. Prop scope handheld: only the small handheld item, no furniture." NE card: back-right view, no face.
- **Gate:** `python3 scripts/extract_strip.py --archetype action_64 ...` exits 0 (the action cards use a 128x72 grid; `studio_64` would sample the wrong grid and fail), then `assemble_sheet.py --perspective action2` (or `action4`) `--archetype action_64` exits 0.
