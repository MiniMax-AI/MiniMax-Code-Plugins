---
name: hillclimb
description: Load to improve one measurable number over many attempts. Freeze the harness, one change per measurement, keep or revert, log every try.
---
<!-- AUTO-GENERATED from skills/hillclimb/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT; THIRD_PARTY.md at the repo root); references/perf-targets.md from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/go-faster. Licence notice: NOTICE.md in this skill's folder. -->
# Hillclimb
One change, one measurement, keep or revert. Never stack untested changes or claim a win from reading code.

1. Ground the workload: pick a case that reproduces the owner's complaint. No case reproduces it: fix the repro first.
2. Fix one metric, the direction that counts as better, and a stop predicate that pairs a target with a minimum number of attempts. For how fast users feel the product, take the targets from `references/perf-targets.md` (p99, input response, frames, cold start, layout shift, idle).
3. Build the harness and prove it is sensitive: contrasting workloads separate as expected, and it prints its error count and the work done. Then freeze it. One command emits the metric as the median of N runs (for an observation-level p99 target: check p99 over combined representative observations per workload, and keep the median and spread of run-level p99s for repeatability).
4. Record the baseline and a green regression gate before any change.
5. Log every attempt with `decision_log.py` from the root `scripts/` folder of the pawstack install: hypothesis, change, before, after, delta, tests, kept or reverted.
6. Each hypothesis names a mechanism ("defer X off the boot path because it blocks first paint"), not "try memoizing". Independent hypotheses may run in parallel worktrees.
7. Accept only when the metric moves past noise and the gate stays green; otherwise revert in full. One commit per accepted fix, staged by name.
8. On a plateau, pivot category, combine near-misses or re-read the source before concluding. Correctness and simplicity outrank the number.
9. Stop at the predicate or when the remaining ideas are marginal. Never relax the predicate.

**Reply:** metric and target, baseline to final with percent delta, attempts kept and reverted, each accepted fix in one line, the log path, the next idea.
