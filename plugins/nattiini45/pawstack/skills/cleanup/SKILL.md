---
name: cleanup
description: Manual-only. Load at the weekly check or when disk runs low. Also after device work or a rule change. Audit worktrees, processes and scratch, delete by class.
---
<!-- AUTO-GENERATED from skills/cleanup/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Cleanup
1. Record free space. Run pawstack `scripts/worktree_audit.py` on worktrees from `git worktree list` (never hand-typed paths) and on agent scratch folders (E9).
2. The audit's bucket is advice. Cross-check it against running threads, live sessions, leases and processes whose identity you have read.
3. Delete by class. Current-run scratch: remove. Generated build or cache output on the repo's allowlist (`node_modules`, `dist`, `build`, `.next`, `__pycache__`): remove. User data, source, uncommitted work, shared worktrees, anything this run did not create: fill `templates/deletion-manifest.md` and get scoped approval. Unknown process evidence fails closed.
4. Clean, merged, unused worktrees: `git worktree remove`, then `git worktree prune`. On Windows unlink junctions first and use literal paths; read back that the main checkout is intact.
5. Uncommitted or unpushed work: land or drop it explicitly, with a decision within a week. Never delete silently. Copy cited evidence out before removing scratch.
6. Stop what you started (servers, emulators, containers, runners) through its own stop path. Never kill by raw PID or process tree.
7. Retirement is incomplete while an autostart, timer, route, alert or scheduler can recreate the thing. Inventory each and read it back.
8. After a rule change, grep every mention (docs, skills, UI copy) and fix or delete it. Flag always-on rule files nearing the harness byte cap (E21).
9. Record free space again and read back that protected paths remain.

**Reply:** space before and after, what was removed by class, each item kept and why, processes or devices left running and why.
