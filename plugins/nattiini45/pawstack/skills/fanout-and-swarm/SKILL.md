---
name: fanout-and-swarm
description: Load before running parallel agents or subagents. Own files disjointly, preflight models, canary first, gate every result yourself.
---
<!-- AUTO-GENERATED from skills/fanout-and-swarm/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Fan-out and swarm
1. State the agent count, the model per role (from `MODELS.md`) and the quota estimate before launch. More than ten agents asks the owner (`paid-spend`).
2. Partition file ownership first. Each writer gets its own worktree cut from a base whose checks pass; writers that share files run in sequence. No `git stash` across worktrees; park work on a branch.
3. Preflight each role: it exists in the host's roster, its model resolves, its reasoning level and tools fit, a concurrency slot is free. Spawn with task, set model and effort explicitly, read them back. Fresh subagents by default; never inherit the lead's execution turn into children.
4. Every brief follows `the-brief`: line one is `Read ~/.minimax/plugins/pawstack/worker.md before anything else.`, then scope, a done check that can fail, a turn or time budget, and the report contract (`VERDICT:` first, under 150 words, full report in a file). Reviewers and verifiers are read-only. Lint the launch for literal placeholders.
5. Canary one worker, then fan out. Checkpoint each finished task to JSON keyed by task.
6. Background workers never fire interactive approval prompts. Before fanning out on sandboxed hosts, the lead pre-fetches any required remote/PR state into a read-only local snapshot once; for unsandboxed writes, workers author and syntax-check one fail-fast script and the lead runs it once.
7. Subscribe to every callback; never end the turn without one. Steer with task_append: name the instruction the steer replaces and wait for the acknowledgement.
8. A worker that fails to start is reported. Never do its work yourself silently.
9. Gate each result: scope diff, checks, the report read against its artifacts and git state. "Completed" with uncommitted files is not done; a turn-limit "failure" may have finished. A cut-off reply: read the report file.
10. A non-author verifier checks the merged result. Then audit strays (branches, worktrees, locks, processes); save strays as patches and ask before deleting.

**Reply:** agents run and spend against the estimate, canary result, what each delivered, what was held back, verifier verdict, strays found.
