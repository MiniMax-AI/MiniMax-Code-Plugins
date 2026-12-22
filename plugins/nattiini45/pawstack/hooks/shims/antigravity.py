#!/usr/bin/env python3
"""Antigravity hook shim: PreToolUse, Stop, SessionStart -> Antigravity wire JSON."""

from __future__ import annotations

import os
from pathlib import Path
import sys
from typing import Any

_HOOKS_ROOT = Path(__file__).resolve().parents[1]
if str(_HOOKS_ROOT) not in sys.path:
    sys.path.insert(0, str(_HOOKS_ROOT))

from core.guard_agent import AgentContext, check_agent_spawn, check_db_cli
from core.guard_destructive import check_destructive
from core.guard_freeze import check_freeze
from core.guard_git import check_git_command, make_live_git_context
from core.guard_privacy import PrivacyContext, check_forge_privacy
from core.guard_session import build_session_context
from core.guard_shell import check_file_path_windows, check_shell
from core.guard_stop import check_stop
from core.types import Decision, HookInput, strongest
from shims.common_io import emit_json, parse_json_safe, read_stdin_bounded, run_shim_safely

_SHELL_TOOLS = frozenset({"run_command", "Bash", "PowerShell"})
_WRITE_TOOLS = frozenset({"write_file", "edit_file", "write_to_file", "replace_file_content", "Write", "Edit", "MultiEdit"})
_FILE_TOOLS = frozenset({"read_file", "write_file", "edit_file", "view_file", "write_to_file", "replace_file_content", "Read", "Write", "Edit", "MultiEdit"})
_AGENT_TOOLS = frozenset({"swarm", "invoke_subagent", "run_workflow", "Agent", "Workflow"})


def _infer_event(payload: dict[str, Any], event_arg: str) -> str:
    if event_arg:
        return event_arg
    if payload.get("hookEventName") or payload.get("hook_event_name"):
        return str(payload.get("hookEventName") or payload["hook_event_name"])
    if "toolCall" in payload or "tool_name" in payload or "command" in payload:
        return "PreToolUse"
    if "transcriptPath" in payload or "fullyIdle" in payload or "terminationReason" in payload:
        return "Stop"
    if "workspacePaths" in payload:
        return "SessionStart"
    return "PreToolUse"


def handle_payload(payload: dict[str, Any], event_arg: str = "") -> tuple[int, dict[str, Any]]:
    event = _infer_event(payload, event_arg)
    hi = HookInput.from_payload(payload, event=event, host="antigravity")

    if event == "PreToolUse":
        verdicts = []
        if hi.tool_name in _WRITE_TOOLS:
            verdicts.append(check_freeze(hi.file_path, cwd=hi.cwd, session_id=hi.session_id, platform=hi.platform))
        if hi.tool_name in _FILE_TOOLS:
            verdicts.append(check_file_path_windows(hi.file_path, platform=hi.platform))
        if hi.tool_name in _SHELL_TOOLS or (not hi.tool_name and hi.command):
            git_ctx = make_live_git_context(hi.cwd, platform=hi.platform)
            priv_ctx = PrivacyContext(cwd=hi.cwd, platform=hi.platform)
            verdicts.append(
                check_destructive(
                    hi.command, tool_name=hi.tool_name or "run_command", host="antigravity", platform=hi.platform, cwd=hi.cwd, headless=hi.headless
                )
            )
            verdicts.append(check_git_command(hi.command, git_ctx, tool_name=hi.tool_name or "run_command", host="antigravity"))
            verdicts.append(
                check_shell(
                    hi.command,
                    tool_name=hi.tool_name or "run_command",
                    host="antigravity",
                    platform=hi.platform,
                    run_in_background=hi.run_in_background,
                )
            )
            verdicts.append(check_forge_privacy(hi.command, priv_ctx, tool_name=hi.tool_name or "run_command", host="antigravity"))
            verdicts.append(check_db_cli(hi.command, tool_name=hi.tool_name or "run_command", host="antigravity", platform=hi.platform))
        if hi.tool_name in _AGENT_TOOLS:
            agent_ctx = AgentContext(
                cwd=hi.cwd,
                session_id=hi.session_id,
                fanout_limit=int(os.environ.get("PAWSTACK_FANOUT_LIMIT") or 10),
                config_dir=_HOOKS_ROOT.parent,
                platform=hi.platform,
            )
            verdicts.append(check_agent_spawn(hi.tool_name, hi.tool_input, agent_ctx))

        v = strongest(verdicts)
        if v.decision == Decision.DENY:
            return 0, {"decision": "deny", "reason": v.format_message()}
        if v.decision == Decision.ASK:
            return 0, {"decision": "force_ask", "reason": v.format_message()}
        if v.decision == Decision.WARN:
            return 0, {"decision": "allow", "reason": v.format_message()}
        return 0, {"decision": "allow"}

    if event == "Stop":
        # Antigravity Stop hook: only check idle stops when not already continuing.
        if payload.get("continuationActive"):
            return 0, {"decision": "allow"}
        v = check_stop(payload)
        if v.decision == Decision.BLOCK_ONCE:
            return 0, {"decision": "continue", "reason": v.format_message()}
        return 0, {"decision": "allow"}

    if event == "SessionStart":
        # Antigravity SessionStart: inject resolved plugin root and run 20KB/24KB rule-budget checks.
        plugin_root = Path(__file__).resolve().parents[2]
        v = build_session_context(
            payload,
            repo_info={"repo": False},
            cwd=hi.cwd,
            session_id=hi.session_id,
            platform=hi.platform,
            install_root=plugin_root,
        )
        parts = [
            f"PAWSTACK_PLUGIN_ROOT={plugin_root.as_posix()} "
            "(resolve <PAWSTACK_PLUGIN_ROOT> in pawstack rules, worker brief, and helper commands to this path)."
        ]
        if not v.is_allow and v.reason:
            parts.append(v.reason)
        return 0, {"injectSteps": [{"systemMessage": {"systemMessage": "\n".join(parts)}}]}

    return 0, {}


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    event_arg = args[0] if args else ""

    def _run() -> int:
        payload = parse_json_safe(read_stdin_bounded())
        code, out = handle_payload(payload, event_arg=event_arg)
        emit_json(out)
        return code

    return run_shim_safely(_run)


if __name__ == "__main__":
    raise SystemExit(main())
