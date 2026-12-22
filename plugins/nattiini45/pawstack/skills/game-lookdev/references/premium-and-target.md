<!-- Adapted from threejs-game-skills (MIT) and dream-loop (MIT). Licence notice: NOTICE.md in this skill's folder. -->
# Premium scorecard, evidence floors and the target-image loop

Three tools for "make it look premium": a scorecard that names what is missing, a check that every cited capture is real, and a loop that aims the build at a picture the owner chose. None of them approves a look. Metrics and judges rank; the owner picks (`look-change`).

## 1. Scorecard
Score captures from active play, not title screens or a lone model. Score desktop and mobile when both ship. Before scoring, write one line per category saying what it means in this game: in a puzzle game "obstacles" may be the board's constraints and "hero" the piece the player moves. Never add enemies, props, glow or particles only to raise a number.

Each category scores 0 (placeholder or no capture), 1 (basic styled), 2 (premium stylised) or 3 (showcase):

| Key | 1 looks like | 2 needs |
|---|---|---|
| `art_direction` | the theme is mostly colour and fog | the theme shapes forms, materials, UI and feedback |
| `hero` | a basic shape with glow | an authored silhouette, trim and readable state cues |
| `obstacles` | roles are hard to tell apart | each role has its own form, telegraph and material |
| `interactables` | generic or missing feedback | authored forms and states that stay readable in motion |
| `world` | sparse repeated blocks | foreground, midground, background and scale cues |
| `materials` | flat roughness or an emissive colour | shared material roles, decals, trim and wear |
| `lighting` | fog and bloom are the style | chosen tone map and exposure, key, fill, rim, contact shadows |
| `vfx_motion` | particles, spinning rings, glow blobs | event-driven effects with clear silhouettes and timing (`web3d-vfx`) |
| `ui_hud` | stat cards from a dashboard | genre states, meters and icons, text that fits |
| `performance` | "seems fine" | renderer counts, target-viewport captures, budget notes |

- **Premium:** every category at 2 or more, average at least 2.3, renderer diagnostics after the graphics work.
- **Showcase:** premium, plus six categories at 3, average at least 2.7, before/after performance numbers.
- **Automatic failures** block both whatever the numbers say: placeholders or unexplained empty space dominate the active frame; the hero is a primitive plus glow; roles cannot be told apart; the HUD is debug cards; fog, darkness, bloom or particles stand in for missing geometry; UI covers the play path, clips text or breaks safe areas; no real-input active-play capture exists; no renderer diagnostics after major graphics work.

Write the card as JSON (`categories` with `score`, `genre` and `evidence` per key, `automatic_failures`, `renderer_diagnostics`, `perf_before_after`) and run `python3 scripts/lookdev_check.py scorecard card.json --claim premium`. `renderer_diagnostics` and `perf_before_after` count only as non-blank path strings (`"r2/info.json"`, `"r2/perf.json"`); null, empty or false leaves that evidence missing. It exits 1 when the claim does not hold and lists what blocks it. Report each category as before and after with one line of evidence; with no baseline, write `not captured`, never a guessed score. A still frame cannot score motion.

## 2. Evidence floors
A cited file that exists can still be empty. `python3 scripts/lookdev_check.py evidence r1/*.png r1/motion.mp4` (or `--list cited.txt`) fails on a missing file, a file under its byte floor (PNG, JPEG, MP4, WebM, GLB 1,024 B; WebP, WAV, FLAC 512 B), a header that does not match the extension (an AVIF, HEIC or JPEG XL still renamed `.mp4` is refused as a still image), empty JSON, and any GIF. A file it cannot read is reported on its own row without stopping the rest of the batch, and a `--list` file that is not UTF-8 is refused with exit 2. Run it on every file the reply cites. Passing means the files are real, not that they show the right thing: open them.

## 3. Target-image loop
For a look aimed at one picture, typically a new scene or a big lookdev pass:
1. **Targets:** generate two or three target screenshots: a real in-engine frame from the game camera, never "concept art", a painting or a cinematic. For an existing game, start from a baseline capture and refine it, so the target improves the game instead of replacing it. A paid image model goes through `paid-spend` (ops-and-platform pack) first.
2. **The owner picks the target** through `look-change`, with the baseline beside each option. Nothing is built before that pick. "No need to confirm the art" in an upstream prompt does not apply here; only the owner can waive this, in their own words, for that task.
3. **Build, then capture** from the target's camera and resolution. `ref --ref target.png --render capture.png` gives per-cell numbers.
4. **Fresh judge each round:** an agent that did not build the scene gets the target, the capture and the previous round's capture and verdict. It scores composition, lighting and materials 0-3 and details 0-1 (total 10) and lists every gap with the exact fix. "This tree looks fake" is not a gap; "the bark has no normal map and the trunk is a cylinder" is.
5. **Ratchet:** keep the best round, revert a round that scores lower or regresses something visible. When the best score has not risen a full point in two rounds, or the judge names the same gap twice, stop tweaking and rethink the approach (assets, camera, light rig). If that rethink also fails, stop and show the owner where it stands.
6. **Finish:** judge at 8 or more and the frame budget met. Then the owner sees the target, the baseline and the final capture side by side from the real build, and decides. The judge's score never ships a look.
