---
name: audio-licence-guard
description: Load before adding an audio library, tool or model. Keeps GPL/AGPL code out of an MIT core, runs it as a separate program, records why.
---
<!-- AUTO-GENERATED from skills/audio-licence-guard/SKILL.md — do not edit directly -->
# Audio licence guard

An MIT audio project stays MIT only if no copyleft code is imported, linked or vendored into what it ships. GPL tools are still useful: run them as separate, user-installed programs. Beside this file: `references/tool-licences.md` (licences with their source URLs, read 2026-12-20) and `scripts/licence_scan.py` (standard library only). Run it from this skill's folder with absolute paths. This is a guard, not legal advice; licence questions with money or a release attached go to the owner.

## Before adding anything
1. Find the licence in the project's own licence file, not a blog or a package index summary; for a model, read both the code licence and the weights licence on the model card. Add the row, URL and date to `references/tool-licences.md` if it is missing.
2. Decide the use:
   - permissive (MIT, BSD, ISC, zlib, Apache-2.0): may be bundled with its notice;
   - weak copyleft (LGPL): dynamic linking with its notice, or a separate program;
   - copyleft (GPL, AGPL): separate program only. JUCE is AGPL-3.0 unless the owner holds its commercial licence, so an MIT plugin core uses CLAP, nih-plug, DPF or iPlug2 instead;
   - no licence or unclear terms: do not copy code or text; link to it at most.
3. Write the integration as a subprocess call with an optional install step (`pluginval`, `matchering`, LMMS render, `fluidsynth -F`), documented in the README as user-installed, never a Python import or a CMake target of the shipped code.

## Check
1. `python3 scripts/licence_scan.py /abs/project --json /abs/out/licence.json`: ERROR for pedalboard or matchering imports and requirement lines, JUCE CMake targets, includes or a vendored `JUCE/` folder, and submodules of JUCE, pluginval, LMMS or Ardour; INFO for the same tools run as programs. Exit 0 clean, 1 errors, 2 usage error.
2. An exception the owner approved is recorded on the command line with its reason: `--allow juce="owner holds a JUCE commercial licence"`. Never add one on your own.
3. Run it in CI next to the tests so a new import fails the pull request.
4. Generated songs carry their model and weights licence in a provenance manifest (`music-model-colab-run`); sample libraries carry a source licence list (`sfz-instrument-build`).

## Rules
- Never copy prose, code or prompts from a GPL, AGPL or unlicensed project into this repository; describe the tool and link it.
- A NOTICE or third-party file lists every bundled permissive dependency with its licence text.

**Reply:** what was checked, scan result (errors with file:line, accepted exceptions with their reasons, external invocations), licences added with URLs, decisions left to the owner.
