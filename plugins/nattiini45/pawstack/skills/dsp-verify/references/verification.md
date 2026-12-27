<!-- Adapted from audio-dsp-skills (MIT), github.com/cwalo/audio-dsp-skills at f9adc73, skills/audio-dsp/references/verification.md (render-program pointer reworded; the per-language programs are not bundled). Licence notice: NOTICE.md in this skill's folder. -->
# Verification: measurements an agent can't game, and listening

## Why

Agents optimise whatever metric they're given. "Minimise null-test residual on a drum loop" can be met by
synthesising a dark loop with no highs (no aliasing to see), dropping samples to line up phase, or clipping outliers to
shrink RMS error — and then reporting PASS. A related failure is **comment–math divergence**: a confident
`// PolyBLEP-smoothed saw` above a naive `2*phase - 1`, or a `startSteal()` helper that is never called. Never accept a
comment, a function name or the agent's own summary as evidence. Measure the output.

**Rule zero:** the code under test never gets to author its own easy stimuli or relax thresholds. You may add
stricter tests. If a gate fails, the fix goes into the DSP core, not the test.

## Rendering a processor offline

Every check below works on files: generate a stimulus with `scripts/dsp_harness.py gen …`, push it through the real
processor offline, write the output, and measure. The bridge is a small test or CLI in the project's language:

1. read the stimulus (float32 WAV, or raw interleaved little-endian `.f32`, which is trivial to read anywhere);
2. `prepare(sampleRate, maxBlock)` then `reset()`; set parameters exactly as the test specifies;
3. process in a block schedule — one fixed size, or the list from `gen blocks` — calling the same `process()` the
   host calls;
4. write the output as float32 (so >0 dBFS survives) and run `measure …`.

The upstream repository ships ready-to-adapt render programs for C++, Swift and Rust (`skills/audio-dsp/references/languages/` there; not bundled here); in any language the program is the same four steps.

For raw files pass `--sr` and `--channels` to `measure`. Keep these renders in the test suite so they run on every
change, and print the harness output in the PR/summary.

## The checks

### 1. Single-tone aliasing — `gen alias` / `measure alias`
A sine above fs/4 (default 0.278·fs = 13 347 Hz at 48 kHz, −1 dBFS) means every harmonic is above Nyquist, so any
spur below Nyquist other than f0 is aliasing. Spurs are labelled with the harmonic that folded there. Gate: ≤ −70
dBFS. Run the un-anti-aliased version first and watch it fail — that proves the test can see the bug.
- Test frequencies must not divide fs neatly (1, 2, 4, 12 kHz at 48 kHz): aliases then land on harmonics and hide.
  The harness fails the run as an invalid stimulus in that case.
- Oscillators and other sources with legitimate harmonics: render a sustained note and use `--harmonics-ok`
  (in-band harmonics excluded). Add `--max-freq 15000` to gate the region where aliases are most audible, and report
  the full-band figure too.

### 2. Two-tone IMD — `gen imd` / `measure imd`
Two tones near 18.5 and 19.5 kHz (−6 dBFS each). A perfect, alias-free nonlinearity still produces in-band
intermodulation (2f1−f2, 2f2−f1, 3f1−2f2 …, and f2−f1 for asymmetric curves), so "all non-harmonic energy is aliasing"
is wrong. The harness explains every spur by its lowest-order product: in-band IMD is listed but not gated; folded
products (aliases) and unexplained spurs are gated at −70 dBFS. The default tones are deliberately offset from a round
grid (18 495.6 / 19 522.1 Hz at 48 kHz) so in-band and folded products never coincide; if you pass round numbers
yourself, labels can become ambiguous.

### 3. Transfer curve and headroom — `gen steps` / `measure steps`
1 kHz steps from −60 to +18 dBFS in 3 dB increments. The harness reports, per step, the amplitude of the 1 kHz
component (the gain actually applied) and the sample peak (which exposes ceilings).
- `--expect unity` for clean stages and neutral settings: ±0.2 dB everywhere, including +18 dBFS.
- `--expect compressor --threshold T --ratio R --knee W [--makeup M] [--detector peak|rms]`: ±0.2 dB of the
  quadratic-soft-knee curve.
- A warning "output peak is pinned" means a hard ceiling — the classic clipper-before-compressor bug — unless the spec
  asks for one.
- Measure the **static** curve with attack at its minimum and a long release (≥ 100 ms), and step lengths several
  times the release. Ballistics change the steady-state level on a sine: a dB-domain smoother with a 1 ms attack
  reads ~0.3 dB light at 1 kHz because it never fully reaches each cycle's peak. Test ballistics separately (step
  response timing against the documented convention).

### 4. Clicks and zipper noise — `gen sine` / `measure clicks`
Render a clean 440 Hz sine while sweeping every continuous parameter (cutoff, delay time, drive, mix, bypass, preset
change) across its whole range, including boundary crossings. The harness high-passes at 2 kHz and flags impulsive
windows above the median, above −90 dBFS and within 60 dB of the signal peak. Dropped samples, unsmoothed steps,
wrap bugs and hard bypass all show up here; a properly smoothed one-pole ramp sits ~70 dB down and passes.

### 5. Block-size invariance — `gen broadband`, `gen blocks`, `measure blocksize`
Render the broadband stimulus twice from a fresh `reset()`: once in one block (or constant max-size blocks if the
processor requires ≤ maxBlock), once with the randomised prime schedule from `gen blocks --frames N
--max-block <host max>`. Include parameter or MIDI events at fixed sample offsets in both renders. Gate: peak
residual ≤ −120 dBFS (1e-6). With `--blocks blocks.json` the harness names the block where divergence starts — look
for state updated once per block (smoothing, LFO phase, envelope, framing).
- Long resonant feedback paths with SIMD tail loops can differ by float rounding order. Either force a fixed reduction
  order, or document a relaxed 1e-5 tolerance in the spec — don't silently loosen it.

### 6. Null and latency — `measure null REF OUT --expect-lag L`
Use for: neutral settings vs dry input, bypass vs dry input, STFT identity, oversampling round-trip, dry/wet at 0 %
wet. The harness finds the best-fit lag, checks it equals the latency the processor reports, and measures the
residual at that lag (gate ≤ −120 dBFS). Use the broadband stimulus — a pure sine is periodic, so its lag is
ambiguous. Render the latency tail: with `--expect-lag L` the output must be exactly L frames longer than the reference, and its first L frames count against silence. A fractional best-fit lag (e.g. 37.5) means a non-integer latency such as ADAA1's half sample.

### 7. Chaos — `gen chaos` / `measure chaos`
A 0 dBFS single-sample impulse then 10 s of silence: zero NaN/Inf, peak ≤ +12 dBFS, no growth after the impulse,
tail decayed below −100 dBFS by the end, no residual DC, no subnormals in the float32 output. Also: call `reset()`
mid-stream and check the output is identical to a fresh instance's; time 5–10 s of silence vs. 5–10 s of noise
(CPU ratio < 1.2 — anything higher means denormals).

### 8. Frequency response — `gen noise` / `measure response`
White noise at −24 dBFS RMS (low enough that saturators stay near-linear), rendered through each version of the
processor. `measure response STIM OUT1 OUT2 … --labels …` removes each file's latency, estimates the magnitude
response (Welch cross-spectrum), tabulates it at a few frequencies normalised to 1 kHz, and reports coherence (low
coherence means the output isn't a linear function of the input — lower the level). `--flat 0.5 --flat-range
20,20000` gates the last file; `--plot response.png` overlays every file. Use it for interpolation dullness, ADAA
roll-off, dry/wet comb filtering, resampler passbands and EQ curves.

### Plots
`measure alias`, `measure steps` and `measure response` take `--plot FILE.png` (needs matplotlib) and
`--overlay OTHER.wav` / extra files with `--labels`, so the original and the fixed render share one figure. The
steps plot adds an error-vs-spec panel when a spec is given, which makes small curve errors (like a knee
discontinuity) visible. Reference these figures from the write-up instead of describing curves in prose.

### 9. Sample rates
Run 1, 3, 5 and 7 at 44.1, 48, 88.2, 96 and 192 kHz (all generators take `--sr`), and once with a live rate change
mid-render (48 → 96 → 44.1 kHz) to expose stale coefficient caches and buffers sized for the first rate. Cutoffs,
attack/release times and latencies (in ms) must match across rates.

## Default gates

| Gate | Default | Fails on |
|---|---|---|
| Block-size invariance | ≤ −120 dBFS (1e-6) | per-block updates, LFO drift, framing |
| Modulated/static delay floor | non-harmonic spurs ≤ −100 dBFS | integer rounding, dropped samples, wrap |
| Single-tone aliasing | ≤ −70 dBFS | missing oversampling, broken ADAA |
| Two-tone aliasing (IMD excluded) | ≤ −70 dBFS | same, near Nyquist |
| Transfer curve | ±0.2 dB, −60…+18 dBFS | wrong stage order, ceilings |
| Clicks | none | smoothing, dropped samples, bypass |
| Chaos | no NaN/Inf, bounded, decays; silence CPU < 1.2× | unstable poles, denormals |
| Real-time | RTSan / allocation audit clean; plugin: `pluginval` level 10 | hidden allocations, locks |

A spec may set stricter or looser numbers; it must say so in writing, with the reason.

## Calibration: what this harness measured on reference processors (48 kHz)

| Processor | Result |
|---|---|
| `tanh(4x)/tanh(4)`, no anti-aliasing, 13 347 Hz | worst alias −10 dBFS — FAIL |
| same, 8× ideal oversampling | worst alias −100 dBFS — PASS |
| same, 2× ideal oversampling + ADAA1 | worst alias −52 dBFS — FAIL at this drive/frequency |
| naive saw at 1046 / 2093 / 4186 Hz (below 15 kHz) | worst alias −30 / −24 / −18 dB re fundamental |
| PolyBLEP saw, same notes (below 15 kHz) | −48 / −41 / −35 dB re fundamental (~17 dB better; ~9 dB near Nyquist) |
| one-pole 10 ms gain smoother, 1 → 0.5 | HF burst ~72 dB below signal — passes clicks |
| instant gain step / one dropped sample | HF burst ~28–31 dB below signal — fails clicks |

So: heavy saturation of high-frequency material needs real oversampling (4–8×), not just ADAA; PolyBLEP is a big
improvement but won't meet −70 dBFS at the top of the keyboard — use MinBLEP, mipmapped wavetables or oversampling if
the spec demands it.

## When the numbers pass but the sound is wrong

Three independent axes: mathematical correctness (does the code implement its equations?), technical quality (no
aliasing, zipper, clicks, DC, comb filtering), musical quality (does it sound good in a mix?). The harness covers the
first two. The third needs a human; say so explicitly when reporting.

Human hearing is not an FFT — masking, equal-loudness contours and mix context change judgements — so listening has to
be controlled:
- **Loudness-match** candidates (ITU-R BS.1770 LUFS for programme material, ear-checked trim on spiky drums). A
  version 1.5 dB louder will be called "punchier, warmer, clearer" even when it is worse.
- **ABX** answers "can a trained listener tell them apart?" A small failed ABX run doesn't prove transparency.
- **Blind, level-matched preference** answers "which is more useful?" — with concrete questions ("which keeps the snare
  snap?"), never "which sounds more analog?".
- Use a fixed corpus (sparse and dense drums, vocal, bass, full mixes, quiet fades) plus a held-out set so nobody
  overfits to three familiar loops.
- Classify every artifact: intended (in the spec), accepted trade-off (measured, documented), defect (fix the math),
  unresolved (measure before deciding).

Final protocol after all automated gates pass: fixed corpus → loudness match → solo and in-mix → moderate and quiet
levels → headphones and monitors → write down observations → confirm anomalies with targeted measurements → archive
the settings with the commit hash.
