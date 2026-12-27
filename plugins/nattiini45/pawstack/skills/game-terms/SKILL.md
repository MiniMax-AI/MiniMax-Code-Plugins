---
name: game-terms
description: Load when a game or 3D term is unclear ("what's X?"). Offline glossary of 338 terms with aliases, symptoms, playable demos and the next workflow.
---
<!-- AUTO-GENERATED from skills/game-terms/SKILL.md — do not edit directly -->
<!-- Glossary meanings adapted from z-stack (MIT); see references/glossary.md and NOTICE.md in this skill's folder. -->
# Game terms

Explain game and 3D jargon offline: meaning, check and next workflow, plus aliases and an online demo where available. `game-audit` grades against this glossary. Run commands from this skill's folder.

Beside this file: `references/glossary.md` (308 craft terms in 19 sections plus 30 terms this pack uses; a symptoms table; one line per term) and `scripts/game_terms.py` (stdlib lookup).

## Answer "what's X?"
1. Look it up instead of answering from memory:
   ```
   python3 scripts/game_terms.py "GTAO"
   python3 scripts/game_terms.py "what's coyote time?"
   python3 scripts/game_terms.py --symptom "my jump didn't register"
   python3 scripts/game_terms.py --list "shadows"
   ```
   It matches exact names, aliases and acronyms (TAA, CSM, PCSS, HZB, SSR, LUT, FTUE, POI, HRTF, LUFS), partial words ("froxel", "toe"), and close spellings. Exit 0 found; 1 not found.
2. **Ambiguous names list every sense** with how to tell them apart: "occlusion" (ambient, specular, culling, audio), "LOD" (mesh, HLOD, audio), "rubber-banding" (difficulty catch-up vs network snap). Ask which one the user means, or answer from the context they are in.
3. **Not found** prints close spellings or says it is missing. Say so plainly; then answer from the engine's own documentation and label it `unverified` or with its source. Never invent a definition or a demo link.
4. Reply in this shape: what it is (one sentence, plain words); why it matters or how a player notices it; how to check it in this game; the next step (the `Next:` workflow); the Atlas demo link when the entry has one ("toggle it on and off to feel the difference").

Pixel-art craft words (block grid, 2:1 isometric, foot pivot, stepped water) live in `pixel-character-craft` (pixel-art pack) and `pixel-scene-craft` (pixel-art pack).

## Tell neighbours apart by symptom
`--symptom` returns the closest rows of the symptoms table: candidate terms plus the observation that separates them. A jump that "didn't register" is coyote time when pressed just after leaving a ledge, jump buffering when pressed just before landing; "stutter" is allocation when periodic, shader compilation on first use.

## Demo links
The 308 craft terms and the "Sys Correctness" overview link to The Game Dev Atlas (gamedev-atlas.pages.dev). Only titles and URLs come from the site. Routes checked 2026-12-16. If offline or a link fails, say so and use the glossary.

## Keep it true
- One glossary: add or fix a term here, never in a second list. Keep one `- **Term**: meaning. *Check:* ...` line per term so `game-audit`'s tally can read it.
- `python3 scripts/game_terms.py --validate` exits 1 on a term without a check or workflow, a duplicate, a malformed or shared demo link, or a symptom row naming an unknown term.

**Reply:** the term as found (or "not in the glossary"), meaning, how to spot or check it, the next workflow, the demo link if any, and which sense you assumed for an ambiguous name.
