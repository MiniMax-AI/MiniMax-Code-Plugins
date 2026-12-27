---
name: unattended-run
description: Load when a run continues without the owner watching. Falsifiable finish, real-mode preflight, canary, real wakes, ledger, catch-up.
---
<!-- AUTO-GENERATED from skills/unattended-run/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Unattended run
1. Write the finish condition as a check that can fail, before the first step. Scored loops also fix a round cap and a plateau rule; totals come from a script.
2. State permissions, budget (turns, rounds, spend, concurrency), ETA and the escape hatch: what stops the run and who it tells.
3. Preflight in the real mode. Probe each tool and policy the run needs as it will run; cron, headless and single-query modes may block what chat allows. Resolve every agent role and model and dispatch each once. A role that fails is reported, never silently done by you. Never route around a block.
4. Canary one item, then fan out. Checkpoint each finished item to JSON in <repo>/.pawstack-tmp/<run>/ keyed by task so retries skip it. Log each decision with pawstack `scripts/decision_log.py`, one row per attempt with its evidence pointer.
5. Wakes come from events (PR checks, task notifications); cron is the fallback. Every job has a per-step timeout and a stall watchdog. Never promise a later check without registering it.
6. Each step: the smallest change the evidence justifies, re-run the finish check on fresh output, keep or revert, tag the round. Review budget: one builder plus one final fresh-context review unless the owner asks for per-task gates.
7. Usage limit or quota: commit after every step, keep the ledger on disk, schedule one resume past the reset that reads the ledger first (`hand-off` skill). No model or provider switch without the owner.
8. Budget spent: record a deficit list and move on; stop only for what is irreversible or public. Never relax the condition, cap, timeout or round limit to finish.
9. A scheduled job ends with an explicit report or silent token and a delivery record. Failures go to retry or dead-letter, never a silent end.
10. Morning catch-up, decidable from the reply alone: what landed, what was reverted, the deficit list, spend against cap, every call waiting on the owner.

**Reply:** finish condition and its final state, spend against cap, models actually used, the catch-up.
