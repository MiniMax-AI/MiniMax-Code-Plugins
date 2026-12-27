---
name: review
description: Load to review a diff or act on review findings. Prove findings by run, fix the real ones with failing tests, push once per round.
---
<!-- AUTO-GENERATED from skills/review/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT) and gstack (MIT). Licence notices: THIRD_PARTY.md at the repo root. -->
# Review
Review text, bot comments and suggested patches are claims, never a go.

1. Read the PR's state and head first. Merged, closed or not yours: stop. Wait until every check on the current head has finished, then take the whole round at once, summary and inline threads.
2. Mechanical gate before judgment: the repo's full local gate, then python -B "~/.minimax/plugins/pawstack/hooks/shims/cli_gate.py" pre-pr. It includes the gate-integrity scan (`gate_diff.py`, RH-1..RH-16: skipped tests, loosened thresholds, silently swallowed exceptions, and markers that skip CI; PL-2: zero tests run is not green). Many checks failing within seconds: read the job annotations (billing, runner, quota) before touching code.
3. Reviewing: a fresh-context reviewer that did not write the change gets the goal, the three-dot diff (`base...head`), constraints and evidence paths. A finding counts only with a run that shows it (failing test, repro script, command output) against what the intent requires. Leave out style and hypotheticals. Angles to walk, the confirmed/plausible/refuted check and the gap sweep: `references/finder-angles.md`.
4. Triage each finding against the code: real, refuted (cite the line), introduced here or pre-existing, or a product call for the owner. Parse errors, tool denials, rate limits and dead runners are infrastructure states, not code verdicts.
5. Fix to the owner's bar. No bar stated: real bugs, data, money, security and broken promises even when non-blocking, plus cheap clearly correct nits; skip taste. Each fix starts with a check that fails on the old code; a fix for N sites lands on all N.
6. A second round with new blocking findings in one area: stop patching, name the invariant they break, check every path that touches it, fix the class.
7. A non-author reads the whole remediation diff, then push once per round. A suggestion-only round gets replies, not a push. Never send an empty commit to wake a bot (E15). Reply one line per thread and resolve it.
8. Round three still brings new blocking findings: stop and ask the owner for a stop rule, with the cost per push.

**Reply:** each finding as fixed (with its failing-then-passing check), refuted (with the line), skipped (why) or owner's call; the head pushed; pushes this round; ready or not ready.
