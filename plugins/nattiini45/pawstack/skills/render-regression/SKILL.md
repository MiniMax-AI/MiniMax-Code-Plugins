---
name: render-regression
description: Load before changing an instrument, plugin or mix render. Golden-file null tests with a dBFS tolerance, CI exit codes and reviewed golden updates.
---
<!-- AUTO-GENERATED from skills/render-regression/SKILL.md — do not edit directly -->
# Render regression

A DSP or instrument change that "should not change the sound" is proven by a null test against a reviewed golden render, not by listening on laptop speakers. Beside this file: `scripts/null_check.py` (standard library only; reads PCM and float WAV). Run it from this skill's folder with absolute paths.

## Set up once per project
1. **Fix the inputs**: a committed MIDI file or stimulus per case, every parameter and preset, the seed of every random source (round robins, humanise, noise), sample rate, block size, and the build (release, same compiler flags).
2. **Render offline** through the real code path (the plugin's offline render, `sfizz_render` for SFZ, the engine's export) to float32 WAV. Also render at a second block size: block-size changes must null too (`dsp-verify`).
3. **Bless the first golden** after the owner has listened to it: `python3 scripts/null_check.py bless /abs/render.wav /abs/golden/case.wav --reason "first reference, approved by the owner"`. Bless writes `case.wav.golden.json` (sha256, format, reason); commit both. Keep goldens in Git LFS or a pinned artifact store if they are large.
4. **List the cases** in a manifest: `{"tolerance_dbfs": -90, "cases": [{"name": "piano-sweep", "golden": "golden/piano.wav", "render": "out/piano.wav", "lag": 0}]}`.

## Every change
1. Re-render every case with the same inputs.
2. Run `python3 scripts/null_check.py suite /abs/regress.json --json /abs/out/regress.json`. Exit 0 pass, 1 a case failed, 2 usage or I/O error. Put this in CI after the render step.
3. A failure names the case, the peak and RMS residual, a length, rate or channel mismatch, NaN/Inf, or a golden that changed without `bless`.
4. **Intended sound change**: render, have the owner listen to old and new losslessly (`media-qa`, verify-and-qa pack), then `bless` with a reason that names the change; the diff shows the new sidecar.

## Tolerances
- Same build, deterministic code: residual -120 dBFS or lower (float rounding only).
- Different compiler or CPU (SIMD, fused multiply-add): about -100 to -90 dBFS; write the chosen value and the reason in the manifest.
- Report latency explicitly with `lag` (frames the render is late); never search for the best lag to make a case pass.
- Loudness targets are not a null test: check those with `media-qa` (verify-and-qa pack).

## Rules
- Never loosen a tolerance or re-bless to make CI green; find out what moved first (`dsp-artifacts`).
- A render that could not run is a failure, not a skip.

**Reply:** cases run and passed, each failure with its residual and cause, goldens re-blessed with their reasons and the owner's listening sign-off, tolerance changes and why.
