---
name: pixel-scene-craft
description: Load before making 2:1 isometric pixel-art scenes. Greybox or 2D layout to 5.25x domino tiles, script gates, any engine and image tool.
---
<!-- AUTO-GENERATED from skills/pixel-scene-craft/SKILL.md — do not edit directly -->
<!-- Adapted from Pixel Barista (MIT; CC0-1.0 art), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4. Licence notice: NOTICE.md in this skill's folder. -->
# Pixel scene craft

2:1 isometric pixel-art environments, 640x360 rooms to multi-zone streets at 32 ortho px/m, with any image tool, for any engine. Run commands from this skill's folder; write outputs to the project (e.g. `pixel_scenes/<scene>/`), never here. Scripts need numpy and Pillow (the audit also scipy).

Beside this file: `references/workflow.md` (modes A, B, C step by step), `references/scene-contract.md` (camera, tiles, maps, thresholds), `references/generator-contracts.md` (requests and gates), `references/greybox-authoring.md`, `references/lossless-reforge.md`, `references/engine-adapters.md` (export and import per engine).

1. **Start small, pick one mode:** 640x360 (9 tiles) first. A = 3D greybox to pixel art, B = pure-2D reskin, C = prop swap or 1:1 surgical patch on a frozen master. Never mix modes.
2. **Greybox (A):** export the map set at azimuth 45, elevation 30 (`scripts/export_greybox_maps.py` or an engine from `references/engine-adapters.md`); street trees stay out (empty pits). Pass `python3 scripts/scene_maps.py check-maps --maps-dir <maps>` and the read-only structural audit before any paint.
3. **Plan tiles:** `python3 scripts/domino_v52.py init --guide <maps>/01_color.png --hard-mask <maps>/02_hard_mask.png --out <work>`, then `guide --work <work> --tile C0`.
4. **Generate through a contract:** every call follows its G- entry, goes through `paid-spend` (ops-and-platform pack) and, for a new look, `look-change`. The owner approves C0 at 300% before batch tiles. Tools per harness: `../pixel-character-craft/references/image-generators.md`.
5. **Commit:** `domino_v52.py commit --work <work> --tile <T> --raw <png> --max-shift 3` refuses a tile off (+0,+0), with overlap MAE >= 12, pure black or intra-cell MAD >= 1.5 (exit 1).
6. **Assemble and audit:** `domino_v52.py restitch --work <work> --out <Master.png> --margin 12`, then
```
python3 scripts/audit_map_completeness.py --master <Master.png> --maps-dir <maps> --out-dir <audit> --max-rb 18 --max-delta-rb 15
```
Fix flags with the bridge or patch commands (`references/workflow.md` stage 4) until exit 0.
7. **Freeze and ship:** `domino_v52.py lock-master`, `python3 scripts/qa_scene_audit.py --master <png> --sha-json <lock>`, then import with nearest filtering, no mipmaps, lossless, integer scale.

## Rules
- Ground albedo stays cool-neutral grey; time of day is the engine's job. No warm, golden or amber words in chained tile prompts.
- No silent generation; a failed gate means regenerate, not `--force`.
- No people, UI or readable text in base maps unless asked.
- Runtime water, walk SDF and 2.5D occlusion: `pixel-water-and-25d-layers`. Characters: `pixel-character-craft`.

**Reply:** mode, canvas and tile count, generator calls with spend records, each gate's command and exit code, audit JSON path, locked SHA-256, engine import used, what was not verified.
