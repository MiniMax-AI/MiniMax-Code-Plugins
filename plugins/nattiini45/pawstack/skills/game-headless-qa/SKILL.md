---
name: game-headless-qa
description: Load before headless engine tests, imports or perf work. Pinned engine, positive smoke markers, non-vacuous fixtures, OS parity, leak baselines.
---
<!-- AUTO-GENERATED from skills/game-headless-qa/SKILL.md — do not edit directly -->
# Game headless QA
1. Pin the engine version and verify the binary or package hash. Never silently substitute a newer engine.
2. Respect the machine's render and GPU lock: check what else holds the GPU or the editor, take the lock before a render or capture, release it after. One heavy engine job at a time (`heavy-run`, ops-and-platform pack).
3. A headless import passes only when it exits zero, logs no bridge or script errors, and prints a positive smoke marker. Process completion alone is not a pass.
4. Prove fixtures are non-vacuous: remove a required cache or fixture and watch the run fail, then restore it and pass.
5. Keep one authoritative fast and full suite list and diff it against the CI arguments so exclusions cannot drift.
6. Run at least one real engine slice with no mocks. Run the same tests on clean Windows and Linux or container environments with isolated services.
7. Preserve behaviour with differential replay or digests and soak runs. Never weaken a threshold to get green.
8. Record p50 and p95 frame or step times with machine load and margin. A tiny margin is fragile, not comfortable.
9. Capture shutdown object and resource leaks against a baseline; unresolved leaks stay open.
10. Captures carry a manifest (engine, build, resolution, frame rate). Any rebuild invalidates earlier verdicts.
11. Godot: read `references/godot.md` first and gate runs, saved scenes and linters with `scripts/godot_gate.py`. Godot exits 0 on script errors, dropped nodes and checks that never ran.
12. Unreal: read `references/unreal.md` first. Check the pin and open editors and gate every run with `scripts/unreal_gate.py`; never touch an editor or play session you did not start.
13. The pixel skills' Godot and WebGL ports (`pixel-character-craft` (pixel-art pack), `pixel-water-and-25d-layers` (pixel-art pack)) follow steps 1, 3 and 4.

**Reply:** engine hash, import and smoke markers, fixture canary result, suite parity, performance margin, leak delta, open failures.
