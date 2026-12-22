---
name: architect
description: Load before non-trivial code where the shape matters. Trace the systems touched, sketch two designs, pick by state ownership and caller load.
---
<!-- AUTO-GENERATED from skills/architect/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Architect
1. Trace every system the change touches: callers, data owners, wire formats, persistence, tests, deploy.
2. Sketch two genuinely different shapes as types, signatures and module boundaries, not prose.
3. Pick the one where each piece of state has one owner, each task has one supported way, and callers need to know least. Name what the other shape does better.
4. List failure modes at each boundary (empty, error, concurrency, partial write, retry) and the test that pins each.
5. Large or contested design: run an arena. Two to four independent agents get the same brief in separate worktrees and each builds the smallest probe of its shape. A judge who wrote none of them compares the probes against criteria written first, and runs settle disputes.
6. Stay in the loop while implementation fills in. If workarounds repeat, redesign instead of patching.
7. Shrinking existing code rather than designing new: simplify-codebase (github.com/tt-a1i/simplify-codebase@f8f7084801272f46e35531dcca29bff20f1935f6, MIT) maps contracts before evidence-backed deletion; installing it is the owner's call.

**Overlaps.** Breaking a stuck or costly premise goes to `first-principles`; locking open owner calls goes to `decision-lock`; this skill compares module shapes and state ownership.

**Reply:** systems traced, the two shapes, the pick and why, failure modes with their tests, open risks.
