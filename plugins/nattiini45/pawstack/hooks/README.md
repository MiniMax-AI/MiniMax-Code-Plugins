# pawstack Hook Engine (`hooks/`)

Zero-dependency Python 3.10+ stdlib enforcement engine implementing canonical rules `E2`, `E3`, `E7`, `E9`, and `E11`–`E26` across all 9 target harnesses.

## 3-Layer Architecture

1. **`hooks/core/` — Pure rule engine (zero harness I/O):**
   - `types.py`: `HookInput`, `Verdict(decision, rule_id, reason, fix)` enforcing **E11** (every blocking/ask verdict carries `rule_id` + concrete `fix`).
   - `shell_parse.py`: Tokenized shell/PowerShell parser (backtick-only escaping in PS, heredoc/here-string stripping, actual-shell detection `ps51|pwsh|bash|sh` — never OS-equals-shell, non-interactive `NO_PROMPT` git/gh runner).
   - `state.py`: Atomic temp-dir JSON state under `<tmpdir>/pawstack-hooks/` (strict `session_id` sanitization; never pollutes repos), plus `/freeze` and spend-ledger helpers.
   - `guard_destructive.py`: Two-tier `/careful` guard (`HIGH` hard-deny, scratch/build auto-allowlist, `MEDIUM` ask + deletion manifest; headless `ask` → `warn` degradation).
   - `guard_freeze.py`: Fail-closed `/freeze` edit boundary canonicalizing `~`, `..`, symlinks, Windows case & drive letters (unparseable target = `DENY`).
   - `guard_git.py`: Tokenized git/gh checks (`stage-by-name`, `multi-worktree-stash`, `no-bypass`, `ci-spend`, `no-push-default`, `merged-pr`, `one-push-per-round`, `fork-pr-target`, `merge-pin`, `merge-go`, `pr-title`, `worktree-place`, tag/release/publish ask, licence-flag deny).
   - `guard_shell.py`: Shell-aware PS 5.1 (`&&`/`||`, bare `curl`, missing `rg`), Bash `shell-mismatch`, `inline-script` (allows `cat > file <<EOF` and trivial 1-line `python -c "print('a\nb')"`), `bounded-wait`, `windows-tmp`, secret file dumps.
   - `guard_privacy.py`: Configurable `PAWSTACK_COMMIT_IDENTITY`/`.pawstack/identity`, forbidden staged paths (allows `.agents/rules|skills|hooks/`; blocks `.agents/tmp|scratch|state`, `.qa/`, `.work/`, `.env*` incl. `.env.development`, keystores, >5 MB), secrets/paths/RFC1918/custom terms (exempts legal notices `LICENSE`/`THIRD_PARTY.md`), fixed Python UTF-8 check (excludes `obj.open()` like `Image.open()`), `public-text`, `repo-private`.
   - `guard_stop.py`: Blocks once (`stop_hook_active` / `continuationActive`) on unarmed wait promises (numeric and `"a few minutes"`), running `background_tasks` (handles `list|dict|malformed`), uncommitted touched files, and unpushed commits.
   - `guard_post_edit.py`: 3-byte UTF-8 BOM, mojibake, mixed CRLF/LF, PS1 non-ASCII BOM, gate-edit warning across `Edit`+`Write`+`MultiEdit`, Windows exit-code notes (`NativeCommandError`, `robocopy`, un-pipefail'd pipes).
   - `guard_session.py`: `SessionStart` (offline-safe `fetch=False` default, opt-in via `PAWSTACK_START_FETCH=1`, behind/diverged/gone, dirty count, `OWNER.md`/`DECISIONS.md` tail, compact ledger re-inject, 20 KB/24 KB rule-budget scan incl. `.agents/rules/*.md` & `~/.gemini/antigravity/*.md`) + `PreCompact` ledger snapshot.
   - `guard_agent.py`: `subagent-model` (`Agent|Task|Workflow`, exempts `fork` & pinned profiles), `fan-out` (>10 ask), `db-change` (MCP `apply_migration` deny / SQL writes & `supabase` CLI ask), `paid-spend` (`.pawstack/spend.json` cap), `gif-deny`.
   - `guard_rules.py`: Case-insensitive basename/nested/home protected rule-file guard, run-receipt validator (accepts `artifact_hash: ""`), handoff consistency guard (safe on `git rm HANDOFF.md`).
   - `agents_md.py`: **E27** repo `AGENTS.md`/`CLAUDE.md`/`GEMINI.md` lint (dead paths and `python`/`npm run`/`make` commands, duplicates, 4 KB/8 KB budget outside markers counted from the raw bytes, leaks, markers; skips the PAWSTACK block, fenced examples and `<!-- keep -->` lines except for the leak scan) and `split_new`, which keeps only findings the branch introduced against the merge-base. Unreadable files or manifests are reported as `unreadable`, never crash, and a missing base is stated as a note. **Gates:** `pre-pr` (base..HEAD) and pre-commit (index copy of tracked rules files, with paths and manifests resolved from the index) fail on new leak, cap and marker findings and print the rest as notes; `cli_gate.py agents-md` lists everything. **Stop** (only when the session wrote a file) blocks once on the same fail-level new findings; advisory new findings and an unknown base go out once per session as a non-blocking `systemMessage` on Claude Code only. Per adapter: Claude Code full; MiniMax Code and WorkBuddy and Qoder block on fail-level findings but show no advisory notes; Antigravity and Hermes Stop are not wired (no touched-file record); ZCode's manifest is advisory with no hook events, so its shim's Stop wiring is not installed; Capy, Hark and ZCode rely on `pre-pr` and pre-commit.
   - `guard_harness.py`: Hermes-only `guard_patch` & sliding-window `guard_loop` (catches `A->B->A->B`); Qoder-only `edit_reread` (clears only on Read tools), `prompt_context`, opt-in `stop_prose`.
2. **`hooks/git/` — Portable Git hooks:**
   - `pre-commit` / `pre_commit.py`: Forbidden paths, >5 MB, identity, lockfile metadata check (never checks host `node` major!), diff leaks, Python UTF-8, handoff consistency.
   - `pre-push` / `pre_push.py`: Allowed remote, default-branch block, fresh-commit-only (`--not --remotes`) leak/identity scan, `.pawstack/ci-local` gate.
3. **`hooks/shims/` — Thin per-harness shims & direct CLI gate:**
   - CLI convention: `python -B "<hooks_dir>/shims/<host>.py" <event_name>` (256 KiB bounded stdin, `isatty()` guard, fail-open outer wrapper).
   - `claude_code.py` (5 events, incl. warn-only `PreToolUse` `additionalContext`), `workbuddy.py` (Claude-compatible 5 events with `{"continue": false}` Stop + global marked-block `AGENTS.md` re-injection), `mcode.py` (Plugin V1 6 events: lowercase tool mapping, Windows PowerShell detection, lazy `PLUGIN_DATA` state, top-level `UserPromptSubmit` context, silent `PreCompact`), `antigravity.py` (`toolCall.args.CommandLine` → `decision`/`force_ask`/`continue`/`injectSteps`), `qoder.py` (exit 2 + E11 stderr), `zcode.py` (advisory/gate slot, skips duplicate read-before-edit), `hermes_plugin/` (`plugin.yaml` + `__init__.py` in-process `pre_llm_call` + `pre_tool_call` + `transform_tool_result` + `pre_verify`).
   - `cli_gate.py`: Direct zero-`sh.exe` CLI (`pre-commit`, `pre-push`, `pre-pr`, `receipt`, `budget`, `agents-md`, `freeze set|clear|show`) for Capy, Hark, ZCode, CI, and restricted Windows sandboxes where MSYS2 `sh.exe` cannot run.

## Optional Per-Repo Config (`.pawstack/`)

- `identity`: `Name <email>` (or `PAWSTACK_COMMIT_IDENTITY` env)
- `private-terms`: literal terms or `re:<regex>`, one per line (also `~/.pawstack/private-terms`)
- `wrong-names`: forbidden misspellings, one per line
- `allow-default-push`: empty marker file permitting direct pushes to `main`/`master`
- `allowed-remote`: single permitted push remote name or URL
- `worktree-root`: relative directory where worktrees must be created
- `ci-local`: single shell command executed before push
- `spend.json`: `{"cap": 300, "spent": 0, "unit": "credits"}`
- `no-start-fetch`: empty marker disabling `SessionStart` `git fetch` even when `PAWSTACK_START_FETCH=1` is set
- `freeze` / `freeze.json`: static `/freeze` directory (or manage dynamically via `cli_gate.py freeze set|clear|show`)

## Verification

```sh
python -B -m unittest discover -s hooks/tests -v
```
