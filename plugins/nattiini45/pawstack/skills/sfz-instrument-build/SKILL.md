---
name: sfz-instrument-build
description: Load to build an SFZ or Decent Sampler instrument. Naming, key and velocity maps, round robins, loop points, lint and a test render.
---
<!-- AUTO-GENERATED from skills/sfz-instrument-build/SKILL.md — do not edit directly -->
# SFZ instrument build

Build a sampled instrument as plain text the owner can version: SFZ first (rendered headless with sfizz, BSD-2-Clause), Decent Sampler `.dspreset` XML from the same map. Beside this file: `scripts/sfz_lint.py` (standard library only). Run it from this skill's folder with absolute paths.

## Steps
1. **Licence the sources**: list every sample with its origin and licence (own recording, CC0, CC-BY with credit). Unknown origin means it does not ship (`audio-licence-guard`).
2. **Name and trim**: one file per note, velocity layer and round robin, e.g. `piano_C4_v3_rr2.wav`; 48 kHz or the source rate, 24-bit or float; trim silence to the first zero crossing before the onset, keep the natural tail, 2 to 5 ms fade at the end only.
3. **Map**: `pitch_keycenter` per sample, `lokey`/`hikey` spreading each sample over at most a few semitones, `lovel`/`hivel` layers with no gaps or overlaps, round robins as `seq_length` plus `seq_position` per region (or `lorand`/`hirand` for random), release samples with `trigger=release`. Put shared opcodes in `<group>` or `<global>`; set `default_path` in `<control>`.
4. **Loops** (sustained instruments): loop points on zero crossings with matching slope, at least a few hundred milliseconds long, `loop_mode=loop_continuous` or `loop_sustain`; check the seam by ear at a slow attack.
5. **Lint**: `python3 scripts/sfz_lint.py /abs/inst.sfz --keys 21-108`. Fix every ERROR (missing files, paths outside the folder, ranges, round-robin gaps, loop points past the sample end, regions that answer the same key and velocity with nothing to tell them apart). Exit 0 clean, 1 errors, 2 usage error.
6. **Test render**: a chromatic and velocity sweep MIDI file through `sfizz_render --sfz /abs/inst.sfz --midi /abs/sweep.mid --wav /abs/out/sweep.wav --float -s 48000 -b 256 --use-eot` (built with the `SFIZZ_RENDER` CMake option). Listen for level jumps between velocity layers and keys, clicks at loop seams and release starts; measure peaks and loudness (`media-qa`, verify-and-qa pack).
7. **Freeze it**: render with fixed round-robin starting positions and keep the sweep as a golden (`render-regression`).
8. **Decent Sampler**: one `<group>` per articulation inside `<groups>`, one `<sample>` per region with `path`, `rootNote`, `loNote`, `hiNote`, `loVel`, `hiVel`, plus `seqMode`/`seqPosition` for round robins and `loopStart`/`loopEnd`/`loopEnabled` for loops (attribute names from the DecentSampler developer guide, decentsampler-developers-guide.readthedocs.io). Open it in Decent Sampler and run its preset validator.

**Reply:** sample count by note, layer and round robin, lint result, render findings (level steps, clicks, loop seams) with times, source licence list, files written.
