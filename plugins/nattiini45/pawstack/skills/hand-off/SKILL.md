---
name: hand-off
description: Load before stopping or passing work to another agent. Park jobs, land work in progress, write a handoff a cold-start agent can verify.
---
<!-- AUTO-GENERATED from skills/hand-off/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Hand-off
Explicit only. On "keep going" or "don't stop", do not hand off.

1. Stop at a safe boundary: finish or back out of the current atomic step. Start nothing new; drain or cancel the subagents you started.
2. Park running work: stop it, or name each job, its output path and when it ends. Nothing waits on a wake that is not registered.
3. Land unfinished work: one `wip:` commit on the current branch, staged by name, and push the branch; or list branch, SHA and path. No PR unless one is already open. Nothing lives only in a working tree or scratch.
4. Append the owner's rulings from this stretch to `DECISIONS.md`, verbatim and dated, with each grant and its scope.
5. Write the handoff from `templates/handoff.md` in the repo, not in scratch: goal, latest owner decision, exact revision, state read now (SHAs, PRs, builds with hashes), done, failed and skipped work, evidence paths, what is in flight, resume command, next wake, open questions, spend against cap.
6. A thread that did not write it plans the next step from the handoff alone and checks each fact and command read-only. Fix every gap it names.
7. Resume after a usage limit only through cron or a restart-surviving scheduler. It reads the handoff first, does nothing while a run is live, and deletes itself at the finish condition. List it back with its next fire time.
8. Give the owner a paste-ready opener: "Read <handoff path> and verify it read-only before acting."

**Overlaps.** Resuming after a pause or compaction is `pickup`; this skill pauses or hands work over.

**Reply:** handoff path, what is still running, what is unpushed, the schedule read back, what the owner owes. This is a pause, not a final report.
