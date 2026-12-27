---
name: pickup
description: Load to resume work after a pause or compaction. Rebuild state from git, PRs, jobs and live systems, and verify inherited claims first.
---
<!-- AUTO-GENERATED from skills/pickup/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Pickup
1. Read `~/.minimax/plugins/pawstack/worker.md`, `~/.minimax/plugins/pawstack/bindings/mcode.md`, `DECISIONS.md`/`OWNER.md` and the newest handoff. Notes, memory and status docs are leads, not state.
2. Rebuild state from the source: `git fetch`, branch against upstream, `git worktree list`, companion repos, open PRs and their heads, issues, running jobs and agents, the live service or build.
3. List what is in flight: agents and their callbacks, background jobs and their output paths, uncommitted files and whose they are. Leave a running worker's tree alone.
4. Verify inherited claims on the real thing. Check "completed" and "failed" alike against artifacts. A green check on an old head proves nothing about this head.
5. Before querying a state database, read its live schema. Before calling a credential or integration missing, name the approved scopes searched and run a read-only probe; never print the value.
6. Diff done against planned and name the resume point. Don't redo finished work. Supersede another agent's report with a note; never rewrite it.
7. Route the rest to the matching skill.

**Overlaps.** Stopping or passing work to another agent is `hand-off`; this skill resumes and re-verifies state.

**Reply:** where it stopped, what you inherited, what is in flight, what you re-verified (claim → read → result), the resume point.
