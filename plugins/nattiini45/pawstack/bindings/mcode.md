# MiniMax Code bindings

- Local Plugin V1: `~/.minimax/plugins/pawstack/`.
- Tools: `ask_user`, `bash`, `read`, `edit`, `write`, `task`, `task_append`, `cron`. On Windows, `bash` runs PowerShell.
- SessionStart injects rules; PreCompact writes a ledger; compact resume re-injects it. Stop honors `stop_hook_active`.
- State uses `PLUGIN_DATA`; Python 3.10+ must be on PATH.
