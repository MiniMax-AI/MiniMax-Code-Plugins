---
name: game-sfx
description: Load before making or placing game sound effects. Map the action beat by beat, source offline from Lumina SFX at a pinned commit, owner picks.
---
<!-- AUTO-GENERATED from skills/game-sfx/SKILL.md — do not edit directly -->
<!-- Adapted from sonilo-skills (MIT), github.com/sonilo-ai/skills at d903cb4, its sfx-prompting.md reference (the action-map method, steps 1-2). Licence notice: NOTICE.md in this skill's folder. Lumina SFX is linked at a pinned commit and run from its own checkout; none of its text, code or sounds is copied. -->
# Game SFX

Footsteps per surface, impacts, weapons, creatures, weather, vehicles and 3D placement, in a game or under a trailer. UI clicks from a ready-made kit need none of this. Beside this file: `scripts/action_map.py` (stdlib). Run it from this skill's folder.

1. **Map the action before choosing any sound.** Watch the picture (step frames with `ffmpeg -i clip.mp4 -vf fps=4 f_%03d.png`, faster for sub-second action) or read the game's event list. Write `map.json`: one `bed` line (setting, materials, ambience), then contiguous segments that break on picture cuts and action beats, never on even splits. Each segment holds one physical event and what it sets off. Describe it as source + material + action ("blade striking an iron shield rim"), never as a mood or a level ("epic", "punchy", "loud"): levels are set in the mix. Mark the one or two hero beats the audio must land. A beat that should stay quiet is `"silent": true`.
2. **Check the map:** `python3 scripts/action_map.py map.json --cuts 1.5,3.0 --fps 30` fails gaps, overlaps, ends past the picture, cuts inside a segment, mix words and more than two heroes.
3. **Source offline with Lumina SFX** (optional; Node 22.12 or newer): clone github.com/LuminaBench/lumina-sfx and check out commit 81939e56b880532b2cb094954a50c5aa7a2ea302 into its own empty folder outside any project, with git hooks off. Read its code before running it, then follow the SKILL.md and references inside that checkout, passing absolute project paths. Never `npx skills add` it globally and never copy its SKILL.md, `recipes/`, `sources/` or catalog into a skills folder or a repo. Its code is MIT, but its sound-library licence forbids redistributing the bank or a collection of its sounds as a pack, sample library, training dataset or agent skill; a game may ship the sounds it uses. Third-party recordings keep their own terms: read `sources/recordings.json`. A paid generator goes through `paid-spend` (ops-and-platform pack); a new library or tool through `audio-licence-guard`.
4. **A new sound is a new look:** two or three variants per hero beat at game level, the owner picks (`look-change`).
5. **Check it in place:** lossless WAV, levels, clicks and sync on a real-fps capture with sound from the player's listening position (`media-qa` (verify-and-qa pack)).
6. **Record provenance per sound:** source (Lumina commit and effect name, recording, or generator job), licence and edits, next to the asset.

**Reply:** the action map with `action_map.py` output, sources with commit or job and licence, variants shown and the owner's pick, sync and level checks, what was not run.
