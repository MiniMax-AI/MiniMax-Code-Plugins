---
name: audio-rt-safety
description: Load to review audio-thread code for real-time safety. Allocations, locks, syscalls, xruns and CPU spikes, each with file:line evidence and a fix.
---
<!-- AUTO-GENERATED from skills/audio-rt-safety/SKILL.md — do not edit directly -->
<!-- Adapted from sonic-skills (Unlicense, public domain), github.com/kunitoki/sonic-skills at 8b6dcfe, skills/audio-dsp-review and skills/audio-performance-debug. Credit: NOTICE.md in this skill's folder. -->
# Audio real-time safety

The audio callback has a hard deadline (buffer / sample rate: 1.33 ms at 64 frames, 48 kHz). If a call has no bounded worst case, it does not belong there. Review or fix; read-only until the owner asks for changes.

Beside this file: `references/realtime-violations.md` (patterns, safe alternatives, per-framework notes, audit checklist) and `references/performance-patterns.md` (profiling by platform, hotspot fixes).

## Review
1. **Find the real-time context**: the callback (`process`, `processBlock`, `render`, `internalRenderBlock`, an AudioWorklet `process`, a cpal/PortAudio closure) and everything it calls, transitively.
2. **Scan the three blocking classes**:
   - allocation: `new`/`malloc`, `make_shared`, string building, container growth, capturing closures, throwing, dropping the last reference to a heap object;
   - locking: any mutex (also `try_lock` with an RAII guard: the unlock may wake a waiter through the kernel), condition variables, futures, unbounded spinning;
   - system calls: logging and printing, file or network I/O, sleep and yield, `assert` in debug builds.
3. **Warnings**: first-touch page faults (pre-touch buffers in prepare), missing denormal protection (`dsp-artifacts`), `rand()` with a global lock, O(N) or rehashing containers.
4. **Report** each finding as: category, `file:line`, the offending code, why it can miss the deadline, the fix (atomics for scalars, an SPSC queue for events, a double buffer or immutable snapshot for larger state, preallocation in prepare).

## Xruns and CPU spikes
1. Measure first: release build, fixed buffer size and voice count, a looped input, profiler attached to the audio thread.
2. Periodic spikes (every N buffers) point to rehash, GC or batched work; random ones to OS jitter or page faults; note-on spikes to allocation; growth with voice count to an O(N²) loop.
3. Fix the top three functions by exclusive time, then re-measure with the same setup and give both numbers.

## Rules
- A finding without `file:line` is a lead, not a verdict. Open the line before you report it.
- After a fix, prove the output did not change: `render-regression` (null test) or `dsp-verify` (block-size invariance).
- Web Audio code goes to `webaudio-worklet-review`; plugin API threading to `plugin-format-review`.

**Reply:** verdict (safe, critical violations, warnings only), findings in priority order with `file:line`, what is done well, fixes made and the before/after measurement, what was not checked.
