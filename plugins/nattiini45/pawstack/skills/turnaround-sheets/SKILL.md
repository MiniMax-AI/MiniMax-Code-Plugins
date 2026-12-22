---
name: turnaround-sheets
description: Load before making 4-view model or rig reference sheets. Anchor-first generation, pose rules per body type, pixel alignment and a drift check.
---
<!-- AUTO-GENERATED from skills/turnaround-sheets/SKILL.md — do not edit directly -->
<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/tpose-turnaround and skills/bird (turnaround sets). Licence notice: NOTICE.md in this skill's folder. -->
# Turnaround sheets

Four aligned orthographic views (front, back, left, right) of a character, creature or prop, for modelling image planes, rigging or multi-view-to-3D. Views generated independently drift in identity and scale, so every view anchors on an approved one and a script proves the alignment. Beside this file: `references/generation.md` (style presets, pose and camera rules per body type, generation order, failure modes, two-pose sets) and `scripts/align_turnaround.py` (stdlib, PNG in and out).

1. **Brief and rights:** style (default photorealistic) and a fixed identity (colours, markings, proportions). Original or owner-authorised subjects only; paid generators through `paid-spend` (ops-and-platform pack).
2. **Pose and camera:** bipeds and winged creatures T-pose, quadrupeds a symmetric standing pose; white background, no shadow, 5-8% margin, 1:1. Exact rules: `references/generation.md`.
3. **Anchor first:** 2-3 anchor candidates, the owner picks (`look-change`); then FRONT -> BACK/LEFT -> RIGHT (quadrupeds: LEFT first). Inspect each image before the next and reject phantom limbs, swept-back limbs, drift, crops, text or shadows.
4. **Two-pose sets** for rigs that swap meshes (bird open and closed wings): eight views of the same individual, each set aligned separately.
5. **Align and prove it** (run commands from this skill's folder):
```
python3 scripts/align_turnaround.py align --front f.png --back b.png --left l.png --right r.png \
  --out-dir out --prefix fox_tpose --size 1024
python3 scripts/align_turnaround.py check --front out/fox_tpose_front.png --back out/fox_tpose_back.png \
  --left out/fox_tpose_left.png --right out/fox_tpose_right.png --tolerance 2
```
`align` flood-fills border-connected near-white to pure white (interior whites survive), scales each view uniformly so crown and foot rows match, sizes to the widest view so nothing crops, centres it, and writes `<prefix>_align_check.png`, a strip (left, right, front, back) with guides at crown, 10%, 30%, 65% and baseline. Flags: `--bg-threshold` (default 12; 45-60 removes a faint floor shadow under a dark subject), `--transparent` (RGBA), `--pad-x/--pad-y` (0.03/0.08), `--check-strip <path>` to keep the strip out of the deliverables. `check` exits 1 when crown or baseline rows differ by more than the tolerance, a subject touches the edge, or sizes differ; 2 on a blank or unreadable image. Input must be PNG: convert first (`ffmpeg -i view.jpg view.png`).
6. **Inspect and hand off:** open the strip and every aligned PNG: crown and feet on the guides, eyes, shoulders and hips level, no crops, specks or drift. Regenerate only the failing view and re-align. Deliver four labelled PNGs, style named.

**Reply:** style and subject, anchor variants and the owner's pick, views regenerated and why, `check` output, file paths, what was not inspected.
