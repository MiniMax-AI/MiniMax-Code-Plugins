<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/game-audit/references/auditor-brief.md. Licence notice: NOTICE.md in this skill's folder. -->
# Auditor brief

Fill the `<…>` slots from steps 1-2 of the audit and give one copy per track to a read-only agent (or work through the tracks yourself). Start all tracks together when the host can run them in parallel.

```text
Read-only audit, very thorough. Do not edit anything, do not build, do not run the game.

Project: <repo path>, <one line: engine/language, genre, setting>.
Where things live: <input/player>, <camera>, <UI/HUD>, <render + shaders>, <audio>, <net/server>, <sim/AI>, <tests>, <bench/profiling>.
Feature switches: <how features are toggled, e.g. "--no-<feature> flags documented in the README">.
Play modes: <on foot, vehicle, fly...>. The mode players launch: <e.g. --play>.
House rules that matter: <frame budget, quality rules>.

Glossary with a meaning and a check per term: <skills folder>/game-terms/references/glossary.md (sections match the audit sections).
Your sections: <section names>.

For EVERY term in those sections, grep its likely spellings (start with: <grep stems for this track>) and read enough code to judge.

Return ONLY:
1. A markdown table, one row per term in glossary order, term written as in the glossary:
   | term | status | evidence | opportunity |
   status: HAVE / HAVE (off) / PARTIAL / MISSING / N/A (append "+ bug" if you found a defect).
   evidence: file:line or --flag, or "none found".
   opportunity: for THIS game, at most 20 words.
2. Five or six bullets: the highest-value gaps for <track goal>, with why.
3. <track-specific one-liner, e.g. "the core loop as the code implements it" / "what multiplayer does today">.

Be factual: PARTIAL rather than a guessed HAVE. Say when a feature exists only in a mode players do not launch, or only behind a switch that is off. N/A only when the term truly does not fit, and say what it maps to instead (hitstop -> vehicle crashes).
```

## Track goals and grep stems

| track | sections (glossary headings, `; `-separated) | goal for bullet 2 | grep stems |
|---|---|---|---|
| Feel | Game feel; Responsiveness | movement and controls that feel great | coyote, buffer, jump, shake, trauma, damp, spring, accel, friction, air, step, slope, ik, foot, ragdoll, rumble, haptic, gamepad, deadzone, sensitivity, ease, prefetch, fade |
| Play and interface | Fun and motivation; Interface; Audio | a world that is fun to explore and easy to navigate | quest, objective, reward, collect, discover, landmark, waypoint, marker, compass, minimap, prompt, tutorial, onboard, photo, schedule, subtitle, remap, colorblind, locali, hrtf, occlusion, reverb, doppler, ambience, music |
| Systems | Multiplayer; Systems correctness; Testing; Production and quality | correctness, safety nets and shipping quality | predict, reconcile, interpolat, rewind, authoritative, tick, delta, interest, jitter, latency, bandwidth, mutex, atomic, idempot, determinis, fixed, origin, assert, proptest, fuzz, golden, bench, blind, telemetry, panic hook, bisect |
| Performance and nature | Performance; Geometry and detail; Nature | holding the frame budget with a denser, more natural world | p99, hitch, timestamp, indirect, instanc, cull, hzb, lod, hlod, impostor, stream, bc7, astc, pipeline cache, permutation, thread, alloc, overdraw, thermal, meshlet, alpha_to_coverage, oit, wind, grass, scatter, biome, litter |
| Image | Light; Shadows and darkness; Materials and surfaces; Reflections; Sky, air and water; Camera; Anti-aliasing and temporal | believable frames under the game's own light | ggx, multiscatter, clearcoat, sheen, aniso, subsurface, parallax, decal, wet, probe, ddgi, ssgi, restir, blas, ies, cluster, caustic, cascade, pcss, gtao, bent, ssr, box projection, atmosphere, froxel, fft, tonemap, exposure, dof, bloom, taa, motion vector, denoise, blue noise |

Engine hints: Godot (`.gd`, `.tscn`, `project.godot`, `Environment`), Unity (`.cs`, `.unity`, `.prefab`, URP/HDRP volume profiles), Unreal (`.cpp/.h`, `DefaultEngine.ini`, console variables `r.*`), Three.js/web (`.ts/.js`, `renderer.*`, `EffectComposer`), custom (`.wgsl/.glsl/.hlsl`, render graph). Grep config and scene files, not only code: many features are a checkbox in a scene or settings file.
