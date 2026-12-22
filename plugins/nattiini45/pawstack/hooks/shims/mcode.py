#!/usr/bin/env python3
"""MiniMax Code (MCode) Plugin V1 hook shim.

MCode uses lowercase native tool names (`bash`, `read`, `write`, `edit`, `task`)
and executes `bash` via PowerShell on Windows (handled by `detect_shell(..., host="mcode")`
while honoring `PAWSTACK_SHELL`). Resolves `PLUGIN_DATA` lazily without mutating
global `tempfile.tempdir` at import time.
"""

from __future__ import annotations

import os
from pathlib import Path
import sys
from typing import Any

_HOOKS_ROOT = Path(__file__).resolve().parents[1]
if str(_HOOKS_ROOT) not in sys.path:
    sys.path.insert(0, str(_HOOKS_ROOT))

from core.guard_harness import check_prompt_context
from core.guard_session import build_session_context, collect_repo_info, write_precompact_ledger
from core.types import HookInput
from shims import claude_code as cc_shim
from shims.common_io import (
    emit_json,
    extract_marked_block,
    parse_json_safe,
    read_stdin_bounded,
    run_shim_safely,
)

_MAX_RULES_INJECT_BYTES = 24_000
_TOOL_ALIASES = {
    "bash": "Bash",
    "read": "Read",
    "write": "Write",
    "edit": "Edit",
    "task": "Task",
}


def _resolve_plugin_root() -> Path:
    env_root = (os.environ.get("MINIMAX_PLUGIN_ROOT") or os.environ.get("PLUGIN_ROOT") or "").strip()
    if env_root:
        return Path(os.path.expanduser(env_root))
    return _HOOKS_ROOT.parent


def _resolve_state_dir(explicit: str | Path | None = None) -> Path | None:
    """Resolve plugin-owned temp state directory lazily, failing open to system tempdir on error."""
    if explicit is not None:
        return Path(explicit)
    plugin_data = (os.environ.get("PLUGIN_DATA") or "").strip()
    if not plugin_data:
        return None
    cand = Path(os.path.expanduser(plugin_data)) / "tmp"
    try:
        cand.mkdir(parents=True, exist_ok=True)
        return cand
    except OSError:
        return None


def _read_plugin_rules(plugin_root: Path) -> str:
    """Read `<plugin_root>/rules.md` safely: prefer marked pawstack block, bounded fallback for plugin-owned rules."""
    rules_path = plugin_root / "rules.md"
    marked = extract_marked_block(rules_path, max_bytes=_MAX_RULES_INJECT_BYTES)
    if marked:
        return marked
    try:
        if not rules_path.is_file():
            return ""
        raw = rules_path.read_text(encoding="utf-8-sig", errors="replace").strip()
    except OSError:
        return ""
    if not raw or len(raw.encode("utf-8")) > _MAX_RULES_INJECT_BYTES:
        return ""
    return raw


def _normalize_payload(payload: dict[str, Any]) -> dict[str, Any]:
    normalized = dict(payload)
    native_name = str(payload.get("tool_name") or "")
    normalized["tool_name"] = _TOOL_ALIASES.get(native_name, native_name)
    tool_input = payload.get("tool_input")
    if isinstance(tool_input, dict):
        tool_input = dict(tool_input)
        if native_name == "task" and not tool_input.get("subagent_type"):
            tool_input["subagent_type"] = str(tool_input.get("agent_name") or "general-purpose")
        normalized["tool_input"] = tool_input
    return normalized


def handle_payload(
    payload: dict[str, Any],
    event_arg: str = "",
    *,
    state_dir: str | Path | None = None,
) -> tuple[int, dict[str, Any] | str | None]:
    hi = HookInput.from_payload(payload, event=event_arg, host="mcode")
    event = hi.event
    sdir = _resolve_state_dir(state_dir)

    if event == "SessionStart":
        info = collect_repo_info(hi.cwd, fetch=False)
        verdict = build_session_context(
            payload,
            repo_info=info,
            cwd=hi.cwd,
            session_id=hi.session_id,
            state_dir=sdir,
            platform=hi.platform,
        )
        rules = _read_plugin_rules(_resolve_plugin_root())
        context = "\n\n".join(part for part in (rules, verdict.reason if not verdict.is_allow else "") if part)
        if not context:
            return 0, None
        return 0, {
            "hookSpecificOutput": {
                "hookEventName": "SessionStart",
                "additionalContext": context,
            }
        }

    if event == "UserPromptSubmit":
        verdict = check_prompt_context(payload, session_id=hi.session_id, state_dir=sdir)
        if verdict.is_allow:
            return 0, None
        return 0, {"additionalContext": verdict.format_message()}

    if event == "PreCompact":
        write_precompact_ledger(
            hi.cwd,
            trigger=str(payload.get("trigger") or "unknown"),
            session_id=hi.session_id,
            state_dir=sdir,
        )
        return 0, None

    if event == "Stop":
        if payload.get("stop_hook_active"):
            return 0, None
        return cc_shim.handle_payload(_normalize_payload(payload), event_arg="Stop", host="mcode", state_dir=sdir)

    if event in ("PreToolUse", "PostToolUse"):
        return cc_shim.handle_payload(_normalize_payload(payload), event_arg=event, host="mcode", state_dir=sdir)

    return 0, None


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    event_arg = args[0] if args else ""

    def _run() -> int:
        try:
            if hasattr(sys.stdout, "reconfigure"):
                sys.stdout.reconfigure(encoding="utf-8")
            if hasattr(sys.stderr, "reconfigure"):
                sys.stderr.reconfigure(encoding="utf-8")
        except Exception:
            pass
        payload = parse_json_safe(read_stdin_bounded())
        code, out = handle_payload(payload, event_arg=event_arg)
        if isinstance(out, dict):
            emit_json(out)
        elif isinstance(out, str) and out:
            sys.stdout.write(out)
            sys.stdout.flush()
        return code

    return run_shim_safely(_run)


if __name__ == "__main__":
    raise SystemExit(main())
