#!/usr/bin/env python3
"""Claude Code hook shim: PreToolUse, PostToolUse, Stop, SessionStart, PreCompact."""

from __future__ import annotations

import os
from pathlib import Path
import sys
from typing import Any

_HOOKS_ROOT = Path(__file__).resolve().parents[1]
if str(_HOOKS_ROOT) not in sys.path:
    sys.path.insert(0, str(_HOOKS_ROOT))

from core.guard_agent import AgentContext, check_agent_spawn, check_db_cli, check_mcp_and_media
from core.guard_destructive import check_destructive
from core.guard_freeze import check_freeze
from core.guard_git import check_git_command, make_live_git_context
from core.guard_post_edit import check_post_tool
from core.guard_privacy import PrivacyContext, check_forge_privacy
from core.guard_rules import check_rule_write
from core.guard_session import build_session_context, write_precompact_ledger
from core.guard_shell import check_file_path_windows, check_shell
from core.guard_stop import check_stop
from core.shell_parse import host_path
from core.types import Decision, HookInput, strongest
from shims.common_io import (
    emit_json,
    parse_json_safe,
    read_stdin_bounded,
    record_touched_file,
    run_shim_safely,
    agents_md_stop_report,
    touched_uncommitted_files,
    unpushed_commit_count,
)

_SHELL_TOOLS = frozenset({"Bash", "PowerShell", "Shell", "shell"})
_FILE_WRITE_TOOLS = frozenset({"Write", "Edit", "MultiEdit", "NotebookEdit"})
_FILE_ALL_TOOLS = frozenset({"Read", "Write", "Edit", "MultiEdit", "NotebookEdit"})
_AGENT_TOOLS = frozenset({"Agent", "Task", "Workflow"})


def handle_payload(
    payload: dict[str, Any],
    event_arg: str = "",
    *,
    host: str = "claude-code",
    state_dir: str | Path | None = None,
) -> tuple[int, dict[str, Any] | str | None]:
    hi = HookInput.from_payload(payload, event=event_arg, host=host)
    event = hi.event

    if event == "PreToolUse":
        verdicts = []
        if hi.tool_name in _FILE_WRITE_TOOLS:
            verdicts.append(
                check_freeze(hi.file_path, cwd=hi.cwd, session_id=hi.session_id, state_dir=state_dir, platform=hi.platform)
            )
            if os.environ.get("PAWSTACK_PROTECT_RULES") == "1" or (Path(hi.cwd) / ".pawstack" / "protect-rules").is_file():
                verdicts.append(check_rule_write(payload, platform=hi.platform))
        if hi.tool_name in _FILE_ALL_TOOLS:
            verdicts.append(check_file_path_windows(hi.file_path, platform=hi.platform))
        if hi.tool_name in _SHELL_TOOLS or (not hi.tool_name and hi.command):
            git_ctx = make_live_git_context(hi.cwd, is_subagent=bool(payload.get("agent_id")), platform=hi.platform)
            priv_ctx = PrivacyContext(cwd=hi.cwd, platform=hi.platform)
            shell_tool = hi.tool_name or "Bash"
            verdicts.append(
                check_destructive(
                    hi.command, tool_name=shell_tool, host=host, platform=hi.platform, cwd=hi.cwd, headless=hi.headless
                )
            )
            verdicts.append(check_git_command(hi.command, git_ctx, tool_name=shell_tool, host=host))
            verdicts.append(
                check_shell(
                    hi.command, tool_name=shell_tool, host=host, platform=hi.platform, run_in_background=hi.run_in_background
                )
            )
            verdicts.append(check_forge_privacy(hi.command, priv_ctx, tool_name=shell_tool, host=host))
            verdicts.append(check_db_cli(hi.command, tool_name=shell_tool, host=host, platform=hi.platform))
        agent_ctx = AgentContext(
            cwd=hi.cwd,
            session_id=hi.session_id,
            fanout_limit=int(os.environ.get("PAWSTACK_FANOUT_LIMIT") or 10),
            state_dir=state_dir,
            platform=hi.platform,
        )
        if hi.tool_name in _AGENT_TOOLS:
            verdicts.append(check_agent_spawn(hi.tool_name, hi.tool_input, agent_ctx))
        if hi.tool_name == "SendUserFile" or hi.tool_name.startswith("mcp__"):
            verdicts.append(check_mcp_and_media(hi.tool_name, hi.tool_input, agent_ctx))

        v = strongest(verdicts)
        if v.decision in (Decision.DENY, Decision.ASK):
            return 0, {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": v.decision.value,
                    "permissionDecisionReason": v.format_message(),
                }
            }
        if v.decision == Decision.WARN:
            # Modern Claude Code supports warn-only PreToolUse via additionalContext (PR #2 verified / PR #6 fix).
            return 0, {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "additionalContext": v.format_message(),
                }
            }
        return 0, None

    if event == "PostToolUse":
        if hi.tool_name in _FILE_WRITE_TOOLS and hi.file_path:
            record_touched_file(
                hi.session_id, hi.file_path, hi.cwd, lambda p: host_path(p, platform=hi.platform), state_dir=state_dir
            )
        v = check_post_tool(hi.tool_name, hi.tool_input, hi.tool_response, cwd=hi.cwd, platform=hi.platform)
        if not v.is_allow:
            return 0, {
                "hookSpecificOutput": {
                    "hookEventName": "PostToolUse",
                    "additionalContext": v.format_message(),
                }
            }
        return 0, None

    if event == "Stop":
        e27: tuple[list[str], list[str]] = ([], [])
        if not (payload.get("stop_hook_active") or payload.get("continuationActive")):
            e27 = agents_md_stop_report(hi.session_id, hi.cwd, state_dir=state_dir)
        v = check_stop(
            payload,
            touched_uncommitted=lambda: touched_uncommitted_files(hi.session_id, hi.cwd, state_dir=state_dir),
            agents_md_findings=lambda: e27[0],
            unpushed_commits=lambda: unpushed_commit_count(hi.cwd),
        )
        if v.decision == Decision.BLOCK_ONCE:
            return 0, {"decision": "block", "reason": v.format_message()}
        if e27[1] and host == "claude-code":
            return 0, {"systemMessage": "[pawstack:E27] AGENTS.md notes (not blocking): " + "; ".join(e27[1][:5])}
        return 0, None

    if event == "SessionStart":
        v = build_session_context(payload, cwd=hi.cwd, session_id=hi.session_id, state_dir=state_dir, platform=hi.platform)
        if not v.is_allow:
            return 0, {
                "hookSpecificOutput": {
                    "hookEventName": "SessionStart",
                    "additionalContext": v.reason,
                }
            }
        return 0, None

    if event == "PreCompact":
        _, instructions = write_precompact_ledger(
            hi.cwd, trigger=str(payload.get("trigger") or "unknown"), session_id=hi.session_id, state_dir=state_dir
        )
        return 0, instructions

    return 0, None


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    event_arg = args[0] if args else ""

    def _run() -> int:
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
