---
name: why-and-how
description: Load for why or how code works, or its blast radius. Cited answers from the record and the code, with load-bearing facts proven by run.
---
<!-- AUTO-GENERATED from skills/why-and-how/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Why and how
Pick the question.

**How (runtime behaviour, placement, layering).** A read-only subagent explores and writes an explanation a senior engineer new to the area could work from: entry points, data flow, owners, layers. For an ambiguous scope, state your reading and go; the owner can redirect.

**Why (rationale, regressions, thresholds).** Answer from the record, not the code: the commits, PRs and review threads that introduced the target and each later change. Cite what the authors wrote, mark your own inferences as inferences, and say what the record does not answer.

**Blast radius (what a change breaks elsewhere).**
1. Read the change, including what it now does differently that the diff does not spell out.
2. Find the one fact it is safe because of. Spend the time there, not on a list of maybes.
3. Look where grep stops: library source at the pinned version and any local patch, execution timing and teardown, wire formats, DB columns, other languages, config.
4. Prove each load-bearing fact as far down this ladder as is cheap, and say where it stopped: claimed, cited `file:line`, failure walked and unreachable, script run against the real code, reproduced in the running app.

**Reply:** the answer with citations; for blast radius, the safety fact, its proof rung, and what it could still break.
