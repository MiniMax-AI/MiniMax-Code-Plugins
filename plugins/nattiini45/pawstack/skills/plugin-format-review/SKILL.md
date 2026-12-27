---
name: plugin-format-review
description: Load to review or build a VST3, CLAP or AU plugin. Thread rules, buses, latency, bypass, stable parameter ids, versioned state and validators.
---
<!-- AUTO-GENERATED from skills/plugin-format-review/SKILL.md — do not edit directly -->
<!-- Adapted from sonic-skills (Unlicense, public domain) at 8b6dcfe (vst3-review, clap-review, au-review), clap-ai-skills (MIT) at 8a3b576 and audio-skills (MIT) at 24d961b (audio-parameters). Licence notices: NOTICE.md in this skill's folder. -->
# Plugin format review

Format bugs rarely fail to compile; they show up as broken recall, silence or a crash in one host. Run `audio-rt-safety` and `dsp-artifacts` on the process path first; this skill adds the format rules on top.

Beside this file: `references/vst3.md`, `references/clap.md` (spec checklist plus the build-and-validate workflow), `references/au.md` (AUv2/AUv3 and `auval`), `references/parameters-and-state.md`.

## Review
1. **Identify the format and structure**: VST3 (`IComponent`, `IAudioProcessor`, `IEditController`), CLAP (`clap_entry`, factory, `clap_plugin_t`, extensions from `get_extension`), AU (`AURenderCallback` or `internalRenderBlock`). Read the matching reference.
2. **Threads**: every host call happens on the thread its spec allows. No main-thread call from `process()`; no Objective-C or Swift runtime call in an AU render block; CLAP work bounced with `request_callback`.
3. **Buses and ports**: the channel layout in `process()` equals what was negotiated or declared; zero-frame and zero-channel blocks are handled.
4. **Latency and tail**: reported, stable while active, changed only through the format's restart path; tail time set for reverbs and delays.
5. **Bypass**: a real bypass parameter that passes audio delay-compensated and keeps consuming parameter events.
6. **Parameters and state** (`references/parameters-and-state.md`): ids stable and never reused, new parameters appended, real units and curves, smoothing for every automatable one, a state version from the first release, every old version still loads, presets keyed by id.
7. **Events**: CLAP events copied before `process()` returns; VST3 parameter queues consumed fully at sample offsets; AU parameter ramps applied sample-accurately.

## Validate
1. CLAP: `clap-validator validate <plugin>.clap` (MIT, may be bundled in CI).
2. VST3 and AU: pluginval (GPL-3.0, github.com/Tracktion/pluginval) and `auval -v <type> <subtype> <manufacturer>` run as separate programs the owner installs; never vendor or link them (`audio-licence-guard`).
3. A real host scan (REAPER, Bitwig or Ardour): load, automate, save, reload, compare.

## Rules
- Validator failures are plugin bugs. Never report "works" without the validator output.
- A released parameter or state change ships with its migration and a test that loads the previous version's state.

**Reply:** format and version, verdict, findings with `file:line` and fix, validator and host-scan results quoted, migration notes, what was not run.
