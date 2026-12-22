---
name: merge-train
description: Manual-only. Load to land one or more PRs or consolidate branches. Order by conflicts, threads and CI, pin the verified head, read every merge back.
---
<!-- AUTO-GENERATED from skills/merge-train/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT) and gstack (MIT). Licence notices: THIRD_PARTY.md at the repo root. -->
# Merge train
1. Before fan-out, list what each PR touches, shared sequences included (migration ids, lockfile, changelog). Overlaps go in one PR or a linear stack. Each checkout, dependency install and device has one writer; readers may run in parallel.
2. Read the base first: fetched default branch, local main equal to `origin/main`; on a fork, PRs target the fork. Probe forge auth once; a 401 is a stop and a report, never a borrowed token. Query flat fields with `gh pr list` first, then fetch nested `commits,comments,reviews,files` per PR via `gh pr view` to avoid GraphQL node caps.
3. Order per PR: conflicts, then review threads (`review` skill, bot comments included), then CI. Report a conflict with the branch that needs the rebase; never force it. Act only on PRs you opened or were handed.
4. Green means every required check is `success` at the current head SHA. Pending, skipped or unknown mergeability is not green — inspect `gh pr checks` to separate real failures from stuck `IN_PROGRESS` bots. Never raw-merge commits carrying large or non-licence binaries into `main` history. One CI run per project at a time on a shared runner.
5. Land lowest first in topological order. Merge by full SHA pinned to the verified head (`--match-head-commit`). Stamp version and changelog at merge, not per PR. In a stack, retarget the next PR once its base lands. A rebase whose `git patch-id` is unchanged carries its verdict; anything else re-verifies.
6. Rebase only when both sides touched a file or the check set changed. Never merge base in just to refresh checks.
7. Read each merge back (state, base, merge commit). A queued or auto-merge is not a merge, and arming one needs the same word as merging. A merged PR takes no more commits.
8. Merging needs the owner's explicit word for that PR, or a standing merge rule they wrote (name it). Watching never authorises it. Every PR update ends "ready" or "not ready".
9. Consolidating branches: a squash-merged branch looks unmerged, so compare trees or patch ids, not ancestry. Prune local branches only after the owner confirms the list.

**Reply:** each PR, its verdict and who gave it, the head merged, how you read it back, branches pruned and kept.
