#!/usr/bin/env python3
"""ZCode ready shim slot: PreToolUse, PostToolUse, Stop, SessionStart.

Deliberately skips read-before-edit / patch-anchor hooks because ZCode enforces
them natively (PR #4 §3.1 / §8). Emits structured JSON on stdout (and exit 2 on
blocking decisions unless `PAWSTACK_ZCODE_ADVISORY=1`).
"""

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
from core.guard_privacy import PrivacyContext, check_forge_privacy
from core.guard_session import build_session_context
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
    agents_md_stop_findings,
    touched_uncommitted_files,
    unpushed_commit_count,
)

_SHELL_TOOLS = frozenset({"Bash", "PowerShell", "Shell", "shell"})
_WRITE_TOOLS = frozenset({"Write", "Edit", "MultiEdit"})
_FILE_TOOLS = frozenset({"Read", "Write", "Edit", "MultiEdit"})
_AGENT_TOOLS = frozenset({"Agent", "Task", "Workflow"})


def handle_payload(payload: dict[str, Any], event_arg: str = "") -> tuple[int, dict[str, Any] | None, str]:
    hi = HookInput.from_payload(payload, event=event_arg, host="zcode")
    event = hi.event
    advisory = os.environ.get("PAWSTACK_ZCODE_ADVISORY") == "1" or bool(payload.get("advisory"))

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
                    hi.command, tool_name=hi.tool_name or "Bash", host="zcode", platform=hi.platform, cwd=hi.cwd, headless=hi.headless or advisory
                )
            )
            verdicts.append(check_git_command(hi.command, git_ctx, tool_name=hi.tool_name or "Bash", host="zcode"))
            verdicts.append(
                check_shell(
                    hi.command, tool_name=hi.tool_name or "Bash", host="zcode", platform=hi.platform, run_in_background=hi.run_in_background
                )
            )
            verdicts.append(check_forge_privacy(hi.command, priv_ctx, tool_name=hi.tool_name or "Bash", host="zcode"))
            verdicts.append(check_db_cli(hi.command, tool_name=hi.tool_name or "Bash", host="zcode", platform=hi.platform))
        agent_ctx = AgentContext(cwd=hi.cwd, session_id=hi.session_id, platform=hi.platform)
        if hi.tool_name in _AGENT_TOOLS:
            verdicts.append(check_agent_spawn(hi.tool_name, hi.tool_input, agent_ctx))
        if hi.tool_name.startswith("mcp__") or hi.tool_name == "SendUserFile":
            verdicts.append(check_mcp_and_media(hi.tool_name, hi.tool_input, agent_ctx))

        v = strongest(verdicts)
        if v.is_allow:
            return 0, {"decision": "allow"}, ""
        if advisory and v.decision != Decision.DENY:
            return 0, {"decision": "warn", "rule_id": v.rule_id, "message": v.format_message()}, ""
        if v.decision in (Decision.DENY, Decision.ASK):
            return 2 if not advisory else 0, {"decision": v.decision.value, "rule_id": v.rule_id, "message": v.format_message()}, v.format_message()
        return 0, {"decision": "warn", "rule_id": v.rule_id, "message": v.format_message()}, ""

    if event == "PostToolUse":
        if hi.tool_name in _WRITE_TOOLS and hi.file_path:
            record_touched_file(hi.session_id, hi.file_path, hi.cwd, lambda p: host_path(p, platform=hi.platform))
        return 0, None, ""

    if event == "Stop":
        v = check_stop(
            payload,
            touched_uncommitted=lambda: touched_uncommitted_files(hi.session_id, hi.cwd),
            agents_md_findings=lambda: agents_md_stop_findings(hi.session_id, hi.cwd),
            unpushed_commits=lambda: unpushed_commit_count(hi.cwd),
        )
        if v.decision == Decision.BLOCK_ONCE:
            return 2 if not advisory else 0, {"decision": "block", "rule_id": v.rule_id, "message": v.format_message()}, v.format_message()
        return 0, None, ""

    if event == "SessionStart":
        v = build_session_context(payload, cwd=hi.cwd, session_id=hi.session_id, platform=hi.platform)
        if not v.is_allow:
            return 0, {"additionalContext": v.reason}, ""
        return 0, None, ""

    return 0, None, ""


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    event_arg = args[0] if args else ""

    def _run() -> int:
        payload = parse_json_safe(read_stdin_bounded())
        code, out, err = handle_payload(payload, event_arg=event_arg)
        if out is not None:
            emit_json(out)
        if err and code != 0:
            sys.stderr.write(err + "\n")
            sys.stderr.flush()
        return code

    return run_shim_safely(_run)


if __name__ == "__main__":
    raise SystemExit(main())
