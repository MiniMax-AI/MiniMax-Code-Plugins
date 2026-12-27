<!-- Adapted from audio-skills (MIT), github.com/strangnet/audio-skills at 24d961b, skills/audio-parameters/SKILL.md and skills/audio-parameters/references/state-and-migration.md (hardware-specific sections left out). Licence notice: NOTICE.md in this skill's folder. -->
# Parameters, saved state and migration

A released plugin's parameter list is a public contract: hosts store automation against it, and projects and presets store its values. Design the list as if it can only grow.

## Parameter rules
- **Ids are stable forever and never reused.** The id (a short machine string such as `tilt` or `out_gain`) keys saved state, presets and automation. Change display names freely; never change an id after release or give a retired id to a new parameter.
- **Order is part of the contract.** Some hosts address parameters by index. Append new parameters at the end; never reorder, insert or delete in the middle of a released list.
- **Define each parameter in real units**: plain range (20 to 20000 Hz, -24 to +24 dB), default, unit and curve. Frequencies and times want a log or skewed curve; dB gains and pans are usually linear. Changing a released range or curve changes what old automation means: treat it as breaking.
- **Decide what can be automated.** Sound-shaping controls are automatable and smoothed. Controls that reallocate, rebuild the graph or change latency (oversampling factor, FFT size, mode switches) are not automatable, or must be safe at audio rate. Every automatable parameter has a smoothing time.

## Versioned state
- Write a format version into state from the first release; bump it whenever the layout or meaning of stored data changes.
- Every old version still loads: read the version, convert forward one step at a time (1 → 2 → 3), keep every converter. Never refuse an old project or silently reset it to defaults.
- Key parameter values by id, not by position. Store plain values (they survive a range change), or both plain and normalised.
- Ignore unknown ids; give ids missing from old state their defaults; clamp loaded values into the current range.
- Parse and convert state off the audio thread, then hand it over without locks (atomics for parameters, a staged copy swapped in for anything bigger).
- Non-parameter state (sample path, pattern, random seed) gets its own version inside the same blob.

## Presets
A preset is a name plus a map from parameter id to plain value. A missing id keeps its default; an unknown id is ignored. Where a target insists on index order, generate that list from the id-keyed source so it cannot drift.

## Changing a released parameter

| Change | Do | Don't |
|---|---|---|
| Rename | Change only the display name; the id stays | Change the id: saved values and automation are lost |
| Remove | Keep it as an inert, non-automatable slot with the same id and index, or retire the id for good on id-only hosts | Delete it from the middle: every later index shifts |
| Change meaning, range or curve | Add a new id at the end, bump the state version, migrate the old value into it, retire the old one | Reuse the old id with a new meaning |
| Change the default | Fine: only new instances see it | |
| Add | Append with a new id; old state takes the default | Insert in the middle |

## Pitfalls
- The display name used as the id, then a typo fixed after release.
- Presets saved as arrays in parameter order.
- A bypass, mode switch or trigger as parameter 0 on a host that nudges the first parameter.
- Tightening a range in a patch release.
- No version in the first release's state.
