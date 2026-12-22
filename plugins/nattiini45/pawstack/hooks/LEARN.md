# Housekeeper, Learner, Evaluator (`hooks/shims/pawlearn.py`)

Stdlib-only, local, everything off by default. Nothing here edits `AGENTS.md`/`CLAUDE.md`, installs a skill or merges. A hook entry exists only in a settings file the owner names with `pawlearn wire`.

`pawlearn` below stands for `python -B <hooks>/shims/pawlearn.py`, where `<hooks>` is the installed bundle's hooks directory (for example `~/.claude/hooks`) or `hooks/` in a checkout. No `pawlearn` executable is put on PATH.

## Three separate switches (all off by default)

| Switch | Turns on | On | Off |
|---|---|---|---|
| Hook wiring | Event delivery to `pawlearn` in one settings file | `pawlearn wire --host claude-code --settings <file> --learn [--housekeep]` | `pawlearn wire --host claude-code --settings <file> --off` |
| Learning store | Recording in this repo | `pawlearn enable` (store: `<git-common-dir>/pawstack-learn/`, or `PAWSTACK_LEARN_DIR`) | delete `<store>/enabled`, or `PAWSTACK_LEARN=0` |
| Session-end cleanup report | A list of cleanup candidates under one root (nothing is deleted) | write `~/.pawstack/housekeep.json` by hand: `{"scratch_root": "<dedicated-scratch-dir>"}` | delete that file |

- `wire` without `--settings` prints the fragment for review and writes nothing. With `--settings` it adds only missing pawlearn entries next to existing hooks and records them in a `_pawlearn_added` key. `--off` removes exactly those recorded entries; a pawlearn hook you added yourself stays. `wire` refuses an interpreter or hook path that contains shell-special characters.
- **Cleanup is report-only on every platform.** `SessionEnd` and `pawlearn housekeep` list candidates and delete nothing; there is no flag or variable that deletes. Deletion is deferred to a separate change.
- pawlearn never writes `~/.pawstack/housekeep.json`. It reads it only when it is a regular file; a symlink, FIFO or other non-regular file is ignored. Wiring, environment variables and repo config never set the root for `SessionEnd`.
- The root must be a real directory. It may not be `/`, home, an ancestor of home, or anywhere inside a git checkout or git directory. This is checked on every read and sweep, including `pawlearn housekeep --root`.

## Events per host

| Host | Events wired | Source |
|---|---|---|
| `claude-code` | `PreToolUse`, `PostToolUse`, `PostToolUseFailure` (Bash), `UserPromptSubmit`; `SessionEnd` with `--housekeep` | Claude Code hooks reference: `PostToolUse` after success, `PostToolUseFailure` after failure (`error` starts with `Exit code N`), `SessionEnd` (default 1.5 s budget, so the hook sets `timeout: 10`) |
| `workbuddy` | `PreToolUse`, `PostToolUse` (Bash) | The events pawstack already wires for WorkBuddy. `SessionEnd`/`PostToolUseFailure` are unverified for this host, so `--housekeep` is refused. |
| other hosts | none | CLI path below |

Outcomes are never guessed:
- Failure: `PostToolUseFailure` (unless `is_interrupt`), a non-zero `exit_code`, or a string response starting `Exit code N` with N ≠ 0.
- Success: an explicit `exit_code: 0`, or a claude-code `PostToolUse` with an object response that is not interrupted.
- Anything else records nothing.

## CLI path (Capy and hosts without events)

| Need | Command |
|---|---|
| Owned scratch dir | `pawlearn scratch --session <id> --root <scratch-root>` |
| Cleanup report (deletes nothing) | `pawlearn housekeep --session <id> --root <scratch-root>` |
| Review gate before "ready"/merge | `gh pr view N --json reviews \| pawlearn check-reviews -` (exit 1 = an approval carries open findings; records nothing) |
| Explicit owner correction | `pawlearn correct --cls <class>` (one is enough to promote) |
| Lessons / proposals | `pawlearn lessons`, `pawlearn propose`, `pawlearn reproduce <L-id>` |
| Skill drafts | `pawlearn skill-drafts --skills-dir <skills>` |
| Instruction drift | `pawlearn --repo <dir> rules-lint` (exit 1 = same-scope contradiction) |
| Rule evaluation | `pawlearn eval --tasks tasks.json --results results.jsonl [--cls <class>]` |
| Share a lesson | `pawlearn review <L-id> --accept` -> `pawlearn export <L-id> --out b.json` -> in repo B `pawlearn import b.json` -> `pawlearn review <L-id> --accept` |

`review` needs an interactive terminal: you type the id to confirm. Piped or agent shells are refused.

## Contracts

- **Housekeeping: what is listed as a candidate.** A sweep lists a direct child dir of the root as a cleanup candidate only when all of these hold: the child carries a regular-file `.pawstack-scratch.json` naming the session (written by `pawlearn scratch`); any nested marker inside it names the same session; and none of the guards below fire. Nothing is deleted; remove candidates yourself after reading the list. Marker and lock files are read only as regular files, so a FIFO or device there cannot block the sweep. It lists for review:
  - unmarked dirs, loose files and malformed markers;
  - other sessions' dirs and dirs with a live `.pawstack-active` lock;
  - dirs holding nested scratch of another session, or any nested entry named `.pawstack-scratch.json` that is not a valid marker file of this session (unreadable, malformed, a symlink or a directory);
  - dirs containing a mount point;
  - symlinks and dirs resolving outside the root;
  - dirs holding a git tree with modified, untracked or ignored files, commits not on a remote (detached HEAD included) or stashes.

  A root that disappears or is replaced during the scan is reported for review instead of raising.
- **Records** hold only class ids, hashed session ids, counts and command heads (the program plus known subcommand words, or the Python script name; no arguments, values, paths or output). Bounded: 90 days, 2,000 rows. The store directory is created 0700 and its files 0600. `pawlearn` commands and its store are never observed.
- **Promotion** needs one of two things: 2 independent verified sessions (retries in one session count once), or 1 explicit `pawlearn correct`. Prompt-heuristic hits (`UserPromptSubmit` text that looks like a correction) are shown but never promote. Untrusted imperatives in tool output never count.
- **Review detector** looks only at each reviewer's latest non-comment review (ordered by `submittedAt`). It reads the structured counts (`**N blocking** · M non-blocking`), finding-table rows (`| minor | **F1** …`, except rows whose status cell says fixed, resolved, closed or done), severity tags, findings headings and open checkboxes. Merging PR N counts as a mistake only after the same session saw an approval with open findings on PR N, with no clean re-review since. If either the view or the merge has no PR number, the match is ambiguous: an accepted lesson still gives its advisory, but nothing is recorded as evidence. A view without a number also makes every earlier numbered result uncertain until that PR is viewed by number again. Counts described as resolved ("fixes 3 issues", "3 issues were fixed", "have been resolved") are not open findings. An explicit structured count always wins.
- **Proposals** are data: fixtures, a test candidate as `.txt`, a hook candidate as JSON. `reproduce` runs only the built-in detector. Tool output can never create, accept or activate a proposal or lesson.
- **Drift** flags opposite-polarity rules with the same action key (up to 8 words before any condition):
  - same file and section, both unconditional: contradiction (fails the lint);
  - a condition word: exception;
  - another file: cross-scope;
  - same polarity: duplicate.

  Paraphrases with different verbs are not matched. Stale paths and commands come from E27 (`core/agents_md.py`) when it is present.
- **Eval** counts only matched `source: "agent"` rows (both arms per task, at least 3 per arm, at least a 10-point effect). Replay rows never yield a verdict.
- **Sharing** exports only owner-accepted local lessons. A bundle carries an allowlisted class, statement, scope, integer counts and a hashed origin. Import type-checks every field and parks the lesson as `unreviewed`. It turns into advisory `PreToolUse` context only after a review in the receiving repo. Imported lessons are never re-exported.
