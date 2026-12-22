---
name: pixel-character-craft
description: Load to make pixel-art character sprite sheets. CC0 pose mannequins, any image generator, gated extraction, PNG plus JSON atlas for any engine.
---
<!-- AUTO-GENERATED from skills/pixel-character-craft/SKILL.md — do not edit directly -->
<!-- Adapted from Pixel Barista (MIT; CC0-1.0 art), github.com/cayden970207/nb3-pixel-character-craft at 519beae. Licence notice: NOTICE.md in this skill's folder. -->
# Pixel character craft

Turn a character design into game-ready pixel sprite sheets: 8-direction isometric (`iso8`), 4-direction top-down (`topdown4`), side-scroller (`side2`), four-legged creatures (`quad_iso8`) and 14 NPC actions. An image generator dresses grey CC0 mannequin pose cards as the character; deterministic scripts pull the result back onto the exact pixel grid, mirror the missing directions, check the gait and write a PNG sheet plus a JSON atlas. Run commands from this skill's folder; write output in the project, never here. Python 3.10+; every script except `sheet_atlas.py` and `embedded_files.py` needs numpy and Pillow (`uv run --with numpy --with pillow python3 ...`).

1. **Ask first:** mode, archetype (32/48/64/128 px, side chibi, creature), starting design, scope (pilot, walk, walk+run+idle, actions). Table and call counts: `references/workflow.md`; scenes, water and community tools: `references/production-flow.md`.
2. **Rig:** `python3 scripts/mannequins.py build --out <project>/pixel_chars/_rig` rebuilds the mannequins, pose cards and CC0 style starters and checks them pixel for pixel against the pinned CC0 set. Custom creature: `scripts/build_quad_mannequins.py`.
3. **Generate through a contract:** `references/generator-contracts.md` (design reference, 2x4 sheet, 1x4 strip, action). Which tool each harness has: `references/image-generators.md`. Every call goes through `paid-spend` (ops-and-platform pack); the owner picks the look (`look-change`). Pilot one direction before the rest.
4. **Gate each output:** `python3 scripts/extract_strip.py --input <raw> --archetype <arch> --output <strip>`. Exit 1 = empty or clipped frame, or block-grid error (`leak_pct` > 2.5, `var_score` > 3.0): regenerate, never loosen. Optional `scripts/stabilize_strip.py`.
5. **Assemble:** `python3 scripts/assemble_sheet.py --perspective <mode> --archetype <arch> --input-dir <strips> --prefix <char> --output <sheet.png> --emit-meta` (exit 1 on failed gait QC), then `python3 scripts/sheet_atlas.py <sheet.meta.json> --cycle walk`.
6. **Import:** `references/engine-adapters.md`: neutral settings (nearest filter, no mipmaps, no compression, pixels per unit, foot pivot), Godot 4, three.js and canvas code (run), Unity and Unreal notes (not run).

## Rules
- Open every extracted strip and the assembled sheet at 300 % before calling it done; numbers rank, the owner approves.
- Back views (N, NE, NW) show no face. `--lock-head` only for big hats on 32/48 px.
- Upstream call counts and stability figures are Nano Banana 3 results; other generators are unmeasured until you run the gates.
- Isometric scenes go to `pixel-scene-craft`; animated pixel water, walk SDF and 2.5D depth layers go to `pixel-water-and-25d-layers`.

**Reply:** generator and model used with spend, gate output per direction, sheet + atlas paths, frames opened, what was not run.
