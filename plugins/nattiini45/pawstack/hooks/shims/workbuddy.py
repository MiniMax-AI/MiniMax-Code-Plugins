#!/usr/bin/env python3
"""WorkBuddy AI hook shim: PreToolUse, PostToolUse, Stop, SessionStart, PreCompact.

WorkBuddy's hook engine is Claude-Code-compatible (same event names, same
`hooks` top-level key, same regex matchers, same stdin payload shape), so this
shim delegates `PreToolUse`, `PostToolUse`, and `PreCompact` to `claude_code.py`
with `host="workbuddy"`, adding two WorkBuddy-specific behaviors:

1. `SessionStart` additionally re-injects the marker-bounded always-on rules
   block from `<config>/AGENTS.md` (WorkBuddy only auto-loads `AGENTS.md` from
   the project root, never from the config dir).
2. `Stop` blocks with `{"continue": false, "reason": ...}` rather than the
   deprecated `decision: "block"` field.

Stdout JSON, exit code 0 on every path (fail-open outer wrapper).
"""

from __future__ import annotations

from pathlib import Path
import sys
from typing import Any

_HOOKS_ROOT = Path(__file__).resolve().parents[1]
if str(_HOOKS_ROOT) not in sys.path:
    sys.path.insert(0, str(_HOOKS_ROOT))

from core.guard_session import build_session_context
from core.guard_stop import check_stop
from core.types import Decision, HookInput
from shims import claude_code as cc_shim
from shims.common_io import (
    emit_json,
    extract_marked_block,
    parse_json_safe,
    read_stdin_bounded,
    run_shim_safely,
    agents_md_stop_findings,
    touched_uncommitted_files,
    unpushed_commit_count,
)

# Cap on re-injected rules bytes. WorkBuddy truncates rule files around 24 KB and
# the pawstack always-on block targets <= 10 KB; anything larger or unmarked is skipped.
_MAX_RULES_INJECT_BYTES = 24_000
_RULES_FILENAMES = ("AGENTS.md",)


def _installed_rules_dir() -> Path:
    """Config dir that holds this hooks tree (i.e. `<config>/hooks` -> `<config>`)."""
    return _HOOKS_ROOT.parent


def _read_marked_block(path: Path) -> str:
    """Return the pawstack-marked block from an installed rules file, or `""`."""
    return extract_marked_block(path, max_bytes=_MAX_RULES_INJECT_BYTES) or ""


def _session_rules_context() -> str:
    """Re-inject the globally installed always-on block (WorkBuddy only auto-loads project AGENTS.md)."""
    base = _installed_rules_dir()
    for name in _RULES_FILENAMES:
        block = _read_marked_block(base / name)
        if block:
            return f"pawstack always-on rules (installed at {base / name}):\n{block}"
    return ""


def handle_payload(
    payload: dict[str, Any],
    event_arg: str = "",
    *,
    state_dir: str | Path | None = None,
) -> tuple[int, dict[str, Any] | str | None]:
    hi = HookInput.from_payload(payload, event=event_arg, host="workbuddy")
    event = hi.event

    if event == "Stop":
        v = check_stop(
            payload,
            touched_uncommitted=lambda: touched_uncommitted_files(hi.session_id, hi.cwd, state_dir=state_dir),
            agents_md_findings=lambda: agents_md_stop_findings(hi.session_id, hi.cwd, state_dir=state_dir),
            unpushed_commits=lambda: unpushed_commit_count(hi.cwd),
        )
        if v.decision == Decision.BLOCK_ONCE:
            # WorkBuddy deprecated `decision: "block"`; block the stop with continue=false.
            return 0, {"continue": False, "reason": v.format_message()}
        return 0, None

    if event == "SessionStart":
        v = build_session_context(payload, cwd=hi.cwd, session_id=hi.session_id, state_dir=state_dir, platform=hi.platform)
        parts = [p for p in (v.reason if not v.is_allow else "", _session_rules_context()) if p]
        if parts:
            return 0, {
                "hookSpecificOutput": {
                    "hookEventName": "SessionStart",
                    "additionalContext": "\n\n".join(parts),
                }
            }
        return 0, None

    if event in ("PreToolUse", "PostToolUse", "PreCompact"):
        return cc_shim.handle_payload(payload, event_arg=event, host="workbuddy", state_dir=state_dir)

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
