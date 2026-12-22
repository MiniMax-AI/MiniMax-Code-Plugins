---
name: bird-rig
description: Load before rigging a bird from two meshes. Dual-mesh Blender rig, 52 bones, six actions, audio sync, seven critique sheets, demo MP4.
---
<!-- AUTO-GENERATED from skills/bird-rig/SKILL.md — do not edit directly -->
<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/bird. Licence notice: NOTICE.md in this skill's folder. -->
# Bird rig
Two meshes of one bird share one skeleton: the open-wing T-pose mesh flies, the closed-wing mesh idles, walks and eats, and both bind to the same 52-bone `Bird_Rig`, so takeoff and touchdown are an instant mesh swap. Folding a single T-pose mesh tears the shoulders; get two meshes (`turnaround-sheets`, game-3d pack, makes the reference views).

Run commands from this skill's folder. Run Blender steps as `blender -b --python-exit-code 1 --python <script> -- <flags>`: without the flag a crashed script exits 0. One heavy Blender job per machine (`heavy-run`, ops-and-platform pack). Every step in detail, with gotchas: `references/pipeline.md`.

1. **Inputs:** original or owner-authorised meshes and sounds; paid generators through `paid-spend` (ops-and-platform pack); new looks start with 2-3 variants and the owner's pick (`look-change`). Spec: `references/mesh-inputs.md`.
2. **Prove the toolchain:** Blender 4.0+ with numpy (`xvfb-run -a` on Linux without a display). Run `scripts/make_test_bird.py` `-- --out-dir <d>`, then steps 4 and 6 on its GLBs: `RIG_OK`, seven sheets, `DEMO_OK`. Then `--defect far-island` must make step 4 exit 2. The fixture proves the pipeline, not looks.
3. **Audio (optional):** `python3 scripts/analyze_audio.py --coo call.wav --flap flaps.wav --out audio_analysis.json`; the call drives beak gape and throat, flap peaks lock takeoff downstrokes.
4. **Rig:** `scripts/rig_bird_blender.py` `-- --open-glb O --closed-glb C --out-dir D --slug S` (plus `--audio-json J --coo-audio A --flap-audio B`). Writes `S_rigged.blend`, `S_rig_report.json`, seven `critique_*.png`. Exit 2 with `ERROR:` is a failed check: fix the input, never loosen a threshold. Bones and weights: `references/rig-spec.md`; actions: `references/animation.md`.
5. **Critique:** open all seven sheets, list every defect, fix with the knobs (`--eye-offset`, `--eye-scale`, `--lid-color`, `--rotate-open-z`, `--rotate-closed-z`, `--height`) or the mesh, re-run, re-open. What each sheet must show: `references/critique-sheets.md`.
6. **Render:** `scripts/render_bird_demo.py` `-- --blend D/S_rigged.blend --out-mp4 D/S_demo.mp4` (1280x720, 24 fps, EEVEE, frames 1-396, contact sheet from the MP4). Open the contact sheet; `ffprobe` the MP4.
7. **Hand off** the real-fps MP4 (never GIF) with lossless audio (`media-qa`, verify-and-qa pack).

## Acceptance
- `S_rig_report.json`: bones 52, deform_bones 47, unweighted 0 on both meshes, hijacked_by_head 0, six actions, seven sheets, fallbacks listed and explained.
- Every critique sheet and the contact sheet opened, defects written down and fixed or reported.
- MP4 at 24 fps with the expected frame count; audio stream present when sound was supplied.

**Reply:** inputs and their licence, toolchain proof (fixture run and planted fault), report numbers, each sheet's defects and fixes, render settings with ffprobe read-back, what was not run.
