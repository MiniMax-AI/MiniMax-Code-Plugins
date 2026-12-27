---
name: safety-guard
description: Manual-only. Use for the careful, freeze or unfreeze commands. Turns on the destructive-command guard or locks edits to one folder, with honest status.
---
<!-- AUTO-GENERATED from skills/safety-guard/SKILL.md — do not edit directly -->
<!-- Adapted in part from gstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Safety guard
> **Safety Enforced (MiniMax Code):** Native local Plugin Hooks on SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, Stop, and PreCompact; writable state stays in PLUGIN_DATA.

Hook wiring on this host: Native MiniMax Plugin V1 Hooks (`mcode.py` on 6 events) + `cli_gate.py`; Python 3.10+ required.

The guard CLI is `cli_gate.py` from the pre-PR gate command (python -B "~/.minimax/plugins/pawstack/hooks/shims/cli_gate.py" pre-pr). Run it the same way, swapping `pre-pr` for the subcommands below.

## /careful
Destructive-command guard (E12), on by default wherever hooks run.
- High risk is denied: recursive delete of `/`, `~`, system or repo roots; force-push to main, master or a shared branch; `git reset --hard` or `git clean -fdx` over uncommitted work; dropping a database.
- Documented scratch and build paths (`node_modules`, `dist`, `build`, `.next`, `__pycache__`, run scratch) pass.
- Medium risk asks: bulk or user-data deletes need `templates/deletion-manifest.md`; history rewrites need the owner's word. Headless runs turn an ask into a warning and a log line, never a silent pass.
- Never route around a block (another shell, a script, an alias). Report it with its rule id and ask.

## /freeze <dir>
1. Ask which folder with ask_user unless the owner named it.
2. Run `cli_gate.py freeze set <dir>`, then `cli_gate.py freeze show`. Report success only when both succeed and show the boundary.
3. Edits outside the boundary are denied, fail-closed: paths resolve through `~`, `..`, symlinks, case and drive letters; an unparseable path is denied.
4. Freeze limits edit tools only. bash commands can still write, so keep shell writes inside the boundary yourself.

## /unfreeze
Run `cli_gate.py freeze clear`, then `freeze show` to read back that no boundary is set. Ending a session does not clear it.

Where hooks are advisory, apply both rules yourself and say so in every report.

**Reply:** guard state (careful on or off, freeze boundary read back), blocks hit with rule ids, what was asked of the owner.
