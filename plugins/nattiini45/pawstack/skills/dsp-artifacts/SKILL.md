---
name: dsp-artifacts
description: Load when audio has clicks, NaN, DC or aliasing. Match the symptom to its cause, then check denormals, NaN/Inf, cancellation, overflow and precision.
---
<!-- AUTO-GENERATED from skills/dsp-artifacts/SKILL.md — do not edit directly -->
<!-- Adapted from sonic-skills (Unlicense, public domain), github.com/kunitoki/sonic-skills at 8b6dcfe, skills/audio-artifacts-debug and skills/audio-numerics-review. Credit: NOTICE.md in this skill's folder. -->
# DSP artifacts and numerics

Artifacts have signatures. Name the symptom before reading code, then review the numeric paths that can cause it. Beside this file: `references/artifact-patterns.md` (questions and causes per artifact) and `references/numerics-pitfalls.md` (mechanisms, safe patterns, FTZ/DAZ per platform, checklist).

## Diagnose a symptom
1. **Characterise it**: clicks (regular? at buffer boundaries? at note on/off or parameter moves?), crackle (level-dependent? only in decays?), silence (sudden or gradual? NaN?), DC (from the first sample or after silence?), aliasing (tracks pitch?), phase (collapses in mono?), latency (wet/dry offset?).
2. **Narrow the cause** with the table in `references/artifact-patterns.md`. Usual pairs: clicks at block intervals → state reset or per-block parameter steps; crackle on decay → denormals; silence after a loud event → NaN from an unguarded `sqrt`, `log`, `acos` or division; DC from the start → uninitialised state; pitch-tracking aliasing → naive oscillator or no oversampling; comb filtering → unreported latency on a parallel path.
3. **Reproduce offline** with the matching stimulus from `dsp-verify` (chaos for NaN and denormals, sine plus parameter sweep for clicks, alias for aliasing, null for latency) and keep the failing render.

## Numerics review
Scan every filter state, feedback path, accumulator and division:
- **Denormals**: feedback with gain below 1 and no FTZ/DAZ or flush; set it per callback on every DSP thread.
- **NaN/Inf**: unguarded divisors, `sqrt` of values that can round negative, inverse trig outside [-1, 1]; validate at entry points in debug builds.
- **Cancellation**: coefficients near DC or Nyquist computed in float; compute them in double or use stable forms (TPT/SVF).
- **Fixed-point overflow**: Q15/Q31 products without widening or saturation.
- **Precision loss**: long float sums (RMS, mixing buses); use a double accumulator or compensated summation.

## Rules
- Fix the cause in the DSP code, never by clamping output or loosening a test threshold.
- A fix is done when the failing render from step 3 passes and `render-regression` shows nothing else moved.

**Reply:** artifact type and when it happens, root cause with `file:line` evidence, the fix, the before/after measurement, what still needs a listening check by the owner.
