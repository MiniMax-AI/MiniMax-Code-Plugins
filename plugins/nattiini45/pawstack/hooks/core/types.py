"""Canonical hook input/verdict types enforcing E11 (rule_id + actionable fix)."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
import os
from typing import Any


class Decision(str, Enum):
    ALLOW = "allow"
    WARN = "warn"
    ASK = "ask"
    DENY = "deny"
    BLOCK_ONCE = "block_once"


_DECISION_RANK = {
    Decision.ALLOW: 0,
    Decision.WARN: 1,
    Decision.ASK: 2,
    Decision.BLOCK_ONCE: 3,
    Decision.DENY: 4,
}


@dataclass(frozen=True)
class Verdict:
    """Normalized rule evaluation outcome across all harnesses.

    E11 invariant: every non-allow verdict that blocks or prompts (`deny`,
    `ask`, `block_once`) MUST carry both a non-empty `rule_id` and a concrete
    actionable `fix`.
    """

    decision: Decision
    rule_id: str = ""
    reason: str = ""
    fix: str = ""

    def __post_init__(self) -> None:
        if self.decision in (Decision.DENY, Decision.ASK, Decision.BLOCK_ONCE):
            if not self.rule_id or not self.rule_id.strip():
                raise ValueError("E11 violation: blocking/ask verdict requires rule_id")
            if not self.fix or not self.fix.strip():
                raise ValueError(f"E11 violation ({self.rule_id}): blocking/ask verdict requires fix")
            if not self.reason or not self.reason.strip():
                raise ValueError(f"E11 violation ({self.rule_id}): blocking/ask verdict requires reason")

    @property
    def is_allow(self) -> bool:
        return self.decision == Decision.ALLOW

    def format_message(self) -> str:
        prefix = f"[pawstack:{self.rule_id}]" if self.rule_id else "[pawstack]"
        if self.fix:
            return f"{prefix} {self.reason} Fix: {self.fix}"
        return f"{prefix} {self.reason}".strip()


def allow() -> Verdict:
    return Verdict(decision=Decision.ALLOW)


def warn(rule_id: str, reason: str, fix: str = "") -> Verdict:
    return Verdict(decision=Decision.WARN, rule_id=rule_id, reason=reason, fix=fix)


def ask(rule_id: str, reason: str, fix: str) -> Verdict:
    return Verdict(decision=Decision.ASK, rule_id=rule_id, reason=reason, fix=fix)


def deny(rule_id: str, reason: str, fix: str) -> Verdict:
    return Verdict(decision=Decision.DENY, rule_id=rule_id, reason=reason, fix=fix)


def block_once(rule_id: str, reason: str, fix: str) -> Verdict:
    return Verdict(decision=Decision.BLOCK_ONCE, rule_id=rule_id, reason=reason, fix=fix)


def strongest(verdicts: list[Verdict | None]) -> Verdict:
    """Return the highest-severity verdict, combining reasons/fixes of tied top rank."""
    active = [v for v in verdicts if v is not None and v.decision != Decision.ALLOW]
    if not active:
        return allow()
    top_rank = max(_DECISION_RANK[v.decision] for v in active)
    top_verdicts = [v for v in active if _DECISION_RANK[v.decision] == top_rank]
    if len(top_verdicts) == 1:
        return top_verdicts[0]
    top_decision = top_verdicts[0].decision
    rule_ids = list(dict.fromkeys(v.rule_id for v in top_verdicts if v.rule_id))
    reasons = list(dict.fromkeys(v.reason for v in top_verdicts if v.reason))
    fixes = list(dict.fromkeys(v.fix for v in top_verdicts if v.fix))
    return Verdict(
        decision=top_decision,
        rule_id=",".join(rule_ids) or "combined",
        reason="; ".join(reasons),
        fix=" ".join(fixes),
    )


def _extract_command(tool_input: dict[str, Any], raw: dict[str, Any]) -> str:
    for src in (tool_input, raw):
        if not isinstance(src, dict):
            continue
        for key in ("CommandLine", "command", "cmd", "script"):
            val = src.get(key)
            if isinstance(val, str) and val:
                return val
    return ""


def _extract_file_path(tool_input: dict[str, Any], raw: dict[str, Any]) -> str:
    for src in (tool_input, raw):
        if not isinstance(src, dict):
            continue
        for key in ("file_path", "path", "Path", "TargetFile", "target_file", "AbsolutePath", "notebook_path"):
            val = src.get(key)
            if isinstance(val, str) and val:
                return val
    return ""


@dataclass
class HookInput:
    """Normalized representation of any harness hook JSON payload."""

    event: str
    host: str = "generic"
    tool_name: str = ""
    tool_input: dict[str, Any] = field(default_factory=dict)
    tool_response: Any = None
    command: str = ""
    file_path: str = ""
    cwd: str = ""
    session_id: str = "unknown"
    run_in_background: bool = False
    stop_hook_active: bool = False
    headless: bool = False
    platform: str = field(default_factory=lambda: "win32" if os.name == "nt" else "posix")
    raw: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def from_payload(
        cls,
        payload: dict[str, Any] | None,
        event: str = "",
        host: str = "generic",
        platform: str | None = None,
    ) -> "HookInput":
        raw = payload if isinstance(payload, dict) else {}
        tool_call = raw.get("toolCall") if isinstance(raw.get("toolCall"), dict) else {}
        tool_name = (
            raw.get("tool_name")
            or raw.get("toolName")
            or tool_call.get("name")
            or ""
        )
        raw_input = (
            raw.get("tool_input")
            or raw.get("toolInput")
            or tool_call.get("args")
            or raw.get("input")
            or {}
        )
        tool_input = raw_input if isinstance(raw_input, dict) else {}

        resolved_event = event or str(raw.get("hook_event_name") or raw.get("hookEventName") or raw.get("event") or "")
        cwd = str(
            raw.get("cwd")
            or os.environ.get("CLAUDE_PROJECT_DIR")
            or (raw.get("workspacePaths")[0] if isinstance(raw.get("workspacePaths"), list) and raw.get("workspacePaths") else "")
            or os.getcwd()
        )
        sid = str(
            raw.get("session_id")
            or raw.get("sessionId")
            or raw.get("conversation_id")
            or raw.get("conversationId")
            or os.environ.get("HERMES_SESSION_ID")
            or os.environ.get("CLAUDE_SESSION_ID")
            or "unknown"
        )
        run_bg = bool(
            tool_input.get("run_in_background")
            or tool_input.get("IsDaemon")
            or raw.get("run_in_background")
        )
        headless = bool(
            raw.get("headless")
            or os.environ.get("PAWSTACK_HEADLESS") in ("1", "true", "TRUE", "yes")
            or os.environ.get("CI") in ("1", "true", "TRUE")
        )
        plat = platform or ("win32" if os.name == "nt" else "posix")
        return cls(
            event=resolved_event,
            host=host,
            tool_name=str(tool_name),
            tool_input=tool_input,
            tool_response=raw.get("tool_response") if "tool_response" in raw else raw.get("toolResponse"),
            command=_extract_command(tool_input, raw),
            file_path=_extract_file_path(tool_input, raw),
            cwd=cwd,
            session_id=sid,
            run_in_background=run_bg,
            stop_hook_active=bool(raw.get("stop_hook_active") or raw.get("continuationActive")),
            headless=headless,
            platform=plat,
            raw=raw,
        )
