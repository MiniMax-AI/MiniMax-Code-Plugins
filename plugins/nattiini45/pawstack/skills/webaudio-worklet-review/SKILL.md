---
name: webaudio-worklet-review
description: Load to review Web Audio or AudioWorklet code. No allocation in process(), batched messages, Atomics for shared memory, autoplay and graph rules.
---
<!-- AUTO-GENERATED from skills/webaudio-worklet-review/SKILL.md — do not edit directly -->
<!-- Adapted from sonic-skills (Unlicense, public domain), github.com/kunitoki/sonic-skills at 8b6dcfe, skills/webaudio-review. Credit: NOTICE.md in this skill's folder. -->
# Web Audio and AudioWorklet review

JavaScript allocation is not `malloc`, but garbage-collector work still lands on the render thread as jitter. Same rule as native code: nothing unbounded inside `process()`. Beside this file: `references/webaudio-violations.md` (bad and good code for each item).

## Review
1. **Architecture**: `AudioWorkletProcessor` (worklet thread), `ScriptProcessorNode` (deprecated, main thread: replace it), a plain node graph, or `OfflineAudioContext` (no deadline).
2. **Inside `process()`**: no `new Float32Array`, object or array literals, closures or string building; buffers preallocated in the constructor and reused. Loop over `output[channel].length`, never a hardcoded 128.
3. **Messaging**: no `port.postMessage` every render quantum; batch at a lower rate (meters at about 10 to 30 Hz) or share a `SharedArrayBuffer` through `Atomics` on integer views (floats travel as bits or through a ring buffer).
4. **Worklet scope**: no `window`, DOM or network inside the module; load data on the main thread and pass it in. Graph changes (`connect`, `disconnect`) happen on the main thread only.
5. **Context lifecycle**: create or `resume()` the `AudioContext` from a user gesture; handle the `suspended` state; close contexts that are no longer used.
6. **Numerics**: the same denormal, NaN and click checks as native code (`dsp-artifacts`); WebAssembly DSP needs explicit flush-to-zero or a DC offset in feedback paths.

## Verify
1. Render the processor in an `OfflineAudioContext` or a headless browser, export float WAV and run `dsp-verify` or `render-regression` on it.
2. On the target device, record the performance panel while the UI is busy: no long tasks on the audio path, no dropouts.

**Overlaps.** Native audio-thread code (C++/Rust callbacks) goes to `audio-rt-safety`; VST3/CLAP/AU host contracts go to `plugin-format-review`.

**Reply:** verdict, findings with `file:line` and fix, offline render and device check results, browsers and devices tested, what was not tested.
