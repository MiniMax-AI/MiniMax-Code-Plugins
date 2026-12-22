---
name: diagnose
description: Load for a bug, regression or repeated failure. Reproduce, baseline, one falsifiable hypothesis at a time, then fix the whole class with a guard.
---
<!-- AUTO-GENERATED from skills/diagnose/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Diagnose
1. Reproduce the failure and capture the raw output. No repro: build one before touching code.
2. Establish the last known-good baseline (commit, build, environment). "Flaky" or "pre-existing" needs a base run or a cited line.
3. State one hypothesis and the observation that would falsify it. Keep what you saw apart from why you think it happened.
4. Change one variable. Re-run the same check and a nearby regression check.
5. Same failure after two strategies: stop and change the mechanism (instrument, bisect, capture packets, read the library source) or escalate. Never mutate again on a third guess.
6. Name the cause as a pattern (code shape, token, API, identifier), not as the screen it showed up on. Search the whole repo for it, config, generated files and other platforms included. List every hit with `file:line`; fix them all or name what is left and why.
7. Add a guard that fails on the pattern (test, lint rule, or pre-commit term) and prove it fails on the old code.
8. Verify on the real build on each platform the pattern touches.

**Reply:** repro, baseline, hypothesis and its falsifier, the variable changed, result, pattern hit list, the guard, remaining uncertainty.
