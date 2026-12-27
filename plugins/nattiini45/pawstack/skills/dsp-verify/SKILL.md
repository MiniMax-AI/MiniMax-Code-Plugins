---
name: dsp-verify
description: Load to measure a DSP change instead of asserting it. Aliasing, transfer curve, clicks, NaN, block-size invariance and latency null tests.
---
<!-- AUTO-GENERATED from skills/dsp-verify/SKILL.md — do not edit directly -->
<!-- Adapted from audio-dsp-skills (MIT), github.com/cwalo/audio-dsp-skills at f9adc73, skills/audio-dsp (workflow and gates condensed; scripts/dsp_harness.py modified and references/verification.md adapted). Licence notice: NOTICE.md in this skill's folder. -->
# DSP verify

DSP can compile and sound fine on one loop, then alias, click on automation or shift with buffer size. Measure output; comments are not evidence.

Beside this file: `scripts/dsp_harness.py` (Python 3.9+, NumPy; `--plot` needs matplotlib) and `references/verification.md`. Run from this folder with absolute paths.

## Steps
1. **Write the contract first**: inputs, outputs, channel layout, state, every sample-rate dependency, latency and whether it is reported, block order, dry/wet law, bypass, invariants (unity at neutral, deterministic). If the project has a DSP spec and the change contradicts it, stop and ask.
2. **Build an offline render**: a small test program in the project's language that reads a stimulus, calls `prepare(sampleRate, maxBlock)` and `reset()`, sets parameters, runs the same `process()` the host calls (one block size, or the schedule from `gen blocks`) and writes float32 output.
3. **Generate, render, measure**:
   ```
   python3 scripts/dsp_harness.py gen alias /abs/stim.wav --sr 48000
   python3 scripts/dsp_harness.py measure alias /abs/out.wav --meta /abs/stim.wav.json
   python3 scripts/dsp_harness.py gen blocks --frames 240000 --seed 1 -o /abs/blocks.json
   python3 scripts/dsp_harness.py measure blocksize /abs/one_block.wav /abs/chunked.wav
   python3 scripts/dsp_harness.py measure null /abs/bb.wav /abs/out.wav --expect-lag 64
   ```
   Also `steps` (transfer curve, headroom), `clicks` (sine under parameter sweeps), `chaos` (impulse, silence), `imd`, `response`. `--help` lists all. Exit 0 pass, 1 gate failed, 2 usage or I/O error.
4. **Run the old code first** where you can and watch the gate fail: that proves the test sees the bug.
5. Repeat at 44.1, 48, 96 and 192 kHz.

## Default gates
Block-size invariance and null at neutral or bypass ≤ -120 dBFS; single-tone aliasing ≤ -70 dBFS in a high-quality mode (measured and reported for the default mode); transfer curve within ±0.2 dB from -60 to +18 dBFS; no clicks; zero NaN/Inf and a decaying tail.

## Rules
- Never weaken a threshold or swap an adversarial stimulus for an easy one; fix the math. A check you could not run is `SKIPPED (reason)`, never `PASS`.
- Quality costs latency and CPU: default to the economical design and offer the expensive mode with its numbers.
- Numbers verify the contract, not the sound: leave the listening verdict to the owner (`look-change`).
- Keep the render program and gates in the repo; symptom-led artifact hunts go to `dsp-artifacts`, golden whole-render checks to `render-regression`.

**Reply:** one line per problem (symptom, cause, fix), a before/after table of the 3 to 6 numbers that matter, decisions the owner must make with their trade-offs, what was skipped and why.
