"""Native Hermes plugin (`pawstack-guard`): live in-process guardrails and rules injection.

Registers Hermes's real lifecycle hooks (`pre_llm_call`, `pre_tool_call`,
`transform_tool_result`, `pre_verify`):
- `pre_llm_call`: injects the marker-bounded `<!-- PAWSTACK:START -->...<!-- PAWSTACK:END -->`
  block from `<HERMES_HOME>/AGENTS.md` (with fallback to the shared install root for
  cloned profiles) on turn 1 (under Hermes's 10 KB spill cap, never touching `SOUL.md`),
  and a concise standing reminder on subsequent turns.
- `pre_tool_call`: runs Hermes-specific `guard_patch` & sliding-window `guard_loop` plus
  universal `/careful`, `/freeze`, git, shell, privacy, and agent checks. Returns Hermes's
  `{"action": "block"|"approve", ...}` directives (and fails open on unexpected errors so
  Hermes's fail-closed timeout/error policy never wedges the session).
- `transform_tool_result`: appends `pre_tool_call` warnings and `guard_post_edit` encoding /
  gate-edit warnings to tool results.
- `pre_verify`: runs `guard_stop` once (`attempt == 0`) to catch unarmed timed-wait promises.
"""

from __future__ import annotations

from collections import OrderedDict
import json
import logging
import os
from pathlib import Path
import sys
import threading
from typing import Any

logger = logging.getLogger(__name__)

_MAX_INJECT_CHARS = 9_500  # Safely below Hermes's 10,000-char hook output spill threshold.
_COMPACT_REMINDER = (
    "[pawstack-guard] Verify live effects before claiming done; locate/read slice before patching; "
    "respect /careful, /freeze, and protected owner rule files; stop on repeated tool loops."
)
_HARD_BLOCK_RULE_FILES = frozenset({"soul.md", "tool-policy.toml"})


def _resolve_hooks_root() -> Path:
    here = Path(__file__).resolve()
    # (a) Explicit pointer file written by scripts/build.py for installed Hermes plugins.
    ptr = here.parent / "pawstack_hooks_root.txt"
    if ptr.is_file():
        try:
            raw = ptr.read_text(encoding="utf-8", errors="replace").strip()
            if raw:
                first = raw.splitlines()[0].strip()
                cand = Path(os.path.expanduser(first))
                if not cand.is_absolute():
                    cand = (here.parent / cand).resolve()
                if (cand / "core").is_dir():
                    return cand
        except OSError:
            pass
    # (b) Installed bundle layout: <target>/plugins/pawstack-guard/__init__.py alongside <target>/hooks/.
    if len(here.parents) >= 3:
        sibling_hooks = here.parents[2] / "hooks"
        if (sibling_hooks / "core").is_dir():
            return sibling_hooks
        # (c) In-repo layout: hooks/shims/hermes_plugin/__init__.py -> hooks/.
        return here.parents[2]
    return here.parent


_HOOKS_ROOT = _resolve_hooks_root()
if str(_HOOKS_ROOT) not in sys.path:
    sys.path.insert(0, str(_HOOKS_ROOT))

from core.guard_agent import AgentContext, check_agent_spawn, check_db_cli, check_mcp_and_media
from core.guard_destructive import check_destructive
from core.guard_freeze import check_freeze
from core.guard_git import check_git_command, make_live_git_context
from core.guard_harness import guard_loop, guard_patch
from core.guard_post_edit import check_post_tool
from core.guard_privacy import PrivacyContext, check_forge_privacy
from core.guard_rules import check_rule_write
from core.guard_shell import check_file_path_windows, check_shell
from core.guard_session import SESSION_START_LINE
from core.guard_stop import check_stop
from core.types import Decision, HookInput, Verdict, strongest
from shims.common_io import extract_marked_block

_SHELL_TOOLS = frozenset({"terminal", "Bash", "PowerShell", "execute_code"})
_EDIT_TOOLS = frozenset({"patch", "edit", "Edit", "edit_file"})
_WRITE_TOOLS = frozenset({"patch", "write_file", "edit", "Edit", "Write", "edit_file", "write"})
_FILE_TOOLS = frozenset({"read_file", "Read", "patch", "write_file", "edit", "Edit", "Write"})
_AGENT_TOOLS = frozenset({"delegate_task", "Agent", "Task", "Workflow"})

_PENDING_WARN_LOCK = threading.Lock()
_PENDING_WARNINGS: OrderedDict[tuple[str, str], str] = OrderedDict()
_MAX_PENDING_WARNINGS = 64


def _stash_warning(session_id: str, tool_call_id: str, message: str) -> None:
    if not message:
        return
    key = (session_id or "", tool_call_id or "")
    with _PENDING_WARN_LOCK:
        _PENDING_WARNINGS[key] = message
        _PENDING_WARNINGS.move_to_end(key)
        while len(_PENDING_WARNINGS) > _MAX_PENDING_WARNINGS:
            _PENDING_WARNINGS.popitem(last=False)


def _pop_warning(session_id: str, tool_call_id: str) -> str:
    key = (session_id or "", tool_call_id or "")
    with _PENDING_WARN_LOCK:
        return _PENDING_WARNINGS.pop(key, "")


def _resolve_rules_block(fallback_root: str | Path | None = None) -> str | None:
    """Locate the marked pawstack AGENTS.md block for this profile, falling back to the shared install root."""
    candidates: list[Path] = []
    hermes_home_env = (os.environ.get("HERMES_HOME") or "").strip()
    if hermes_home_env:
        candidates.append(Path(os.path.expanduser(hermes_home_env)) / "AGENTS.md")
    if fallback_root is not None:
        candidates.append(Path(fallback_root) / "AGENTS.md")
    if _HOOKS_ROOT.name == "hooks":
        candidates.append(_HOOKS_ROOT.parent / "AGENTS.md")
    here = Path(__file__).resolve()
    if len(here.parents) >= 3:
        candidates.append(here.parents[2] / "AGENTS.md")

    seen: set[str] = set()
    for path in candidates:
        key = os.path.normcase(str(path))
        if key in seen:
            continue
        seen.add(key)
        block = extract_marked_block(path, max_bytes=24_576, max_chars=_MAX_INJECT_CHARS)
        if block:
            return block
    return None


def pre_llm_call(
    context: dict[str, Any] | None = None,
    *,
    is_first_turn: bool | None = None,
    conversation_history: list[Any] | None = None,
    fallback_root: str | Path | None = None,
    **_kwargs: Any,
) -> dict[str, Any] | None:
    """Hermes `pre_llm_call` hook: inject marked AGENTS.md on turn 1, compact reminder after.

    Returns `{"context": "..."}` — the exact wire shape read by Hermes's
    `_collect_pre_llm_call_context` without mutating `SOUL.md` or breaking prompt caching.
    """
    try:
        first = is_first_turn if is_first_turn is not None else (not bool(conversation_history))
        # Preserve legacy positional dict call (`pre_llm_call({})`) while returning Hermes's `context`.
        if isinstance(context, dict) and is_first_turn is None and conversation_history is None:
            first = False
        if first:
            block = _resolve_rules_block(fallback_root=fallback_root)
            return {"context": "\n\n".join(p for p in (SESSION_START_LINE, block) if p)}
        return {"context": _COMPACT_REMINDER}
    except Exception as exc:
        logger.warning("pawstack-guard pre_llm_call failed open: %s", exc)
        return None


def evaluate_tool_call(
    payload: dict[str, Any],
    state_dir: str | Path | None = None,
) -> Verdict:
    """Evaluate a Hermes tool-call payload through core + Hermes-specific guards."""
    hi = HookInput.from_payload(payload, event="PreToolUse", host="hermes")
    verdicts: list[Verdict | None] = [
        guard_loop(payload, session_id=hi.session_id, state_dir=state_dir, platform=hi.platform)
    ]

    if hi.tool_name in _EDIT_TOOLS:
        verdicts.append(guard_patch(payload, platform=hi.platform))
    if hi.tool_name in _WRITE_TOOLS:
        verdicts.append(
            check_freeze(hi.file_path, cwd=hi.cwd, session_id=hi.session_id, state_dir=state_dir, platform=hi.platform)
        )
        verdicts.append(check_rule_write(payload, platform=hi.platform))
    if hi.tool_name in _FILE_TOOLS:
        verdicts.append(check_file_path_windows(hi.file_path, platform=hi.platform))

    if hi.tool_name in _SHELL_TOOLS and hi.command:
        # `make_live_git_context()` is lazy (zero subprocess spawns on non-git commands),
        # so calling `check_git_command()` unconditionally enforces E16/E9 non-git rules too.
        git_ctx = make_live_git_context(hi.cwd, platform=hi.platform)
        priv_ctx = PrivacyContext(cwd=hi.cwd, platform=hi.platform)
        verdicts.append(
            check_destructive(
                hi.command, tool_name=hi.tool_name, host="hermes", platform=hi.platform, cwd=hi.cwd, headless=hi.headless
            )
        )
        verdicts.append(check_git_command(hi.command, git_ctx, tool_name=hi.tool_name, host="hermes"))
        verdicts.append(check_forge_privacy(hi.command, priv_ctx, tool_name=hi.tool_name, host="hermes"))
        verdicts.append(
            check_shell(
                hi.command, tool_name=hi.tool_name, host="hermes", platform=hi.platform, run_in_background=hi.run_in_background
            )
        )
        verdicts.append(check_db_cli(hi.command, tool_name=hi.tool_name, host="hermes", platform=hi.platform))

    agent_ctx = AgentContext(
        cwd=hi.cwd,
        session_id=hi.session_id,
        fanout_limit=int(os.environ.get("PAWSTACK_FANOUT_LIMIT") or 10),
        state_dir=state_dir,
        platform=hi.platform,
    )
    if hi.tool_name in _AGENT_TOOLS:
        verdicts.append(check_agent_spawn(hi.tool_name, hi.tool_input, agent_ctx))
    if hi.tool_name.startswith("mcp__") or hi.tool_name == "SendUserFile":
        verdicts.append(check_mcp_and_media(hi.tool_name, hi.tool_input, agent_ctx))

    return strongest(verdicts)


def pre_tool_call(
    tool_name: str = "",
    args: dict[str, Any] | None = None,
    session_id: str = "",
    task_id: str = "",
    tool_call_id: str = "",
    cwd: str = "",
    platform: str = "",
    state_dir: str | Path | None = None,
    **_kwargs: Any,
) -> dict[str, str] | None:
    """Live Hermes `pre_tool_call` hook returning `{"action": "block"|"approve", "message": ...}` or `None`.

    Fails open on unexpected internal errors because Hermes treats unhandled `pre_tool_call`
    exceptions as fail-closed tool vetoes.
    """
    try:
        tool_args = args if isinstance(args, dict) else {}
        effective_cwd = str(tool_args.get("workdir") or cwd or os.getcwd())
        sid = session_id or task_id or os.environ.get("HERMES_SESSION_ID") or "unknown"
        is_headless = (
            str(platform or "").strip().lower() == "subagent"
            or os.environ.get("PAWSTACK_HEADLESS") in ("1", "true", "TRUE", "yes")
            or os.environ.get("CI") in ("1", "true", "TRUE")
        )
        payload: dict[str, Any] = {
            "tool_name": tool_name,
            "tool_input": tool_args,
            "cwd": effective_cwd,
            "session_id": sid,
            "run_in_background": bool(tool_args.get("background") or tool_args.get("run_in_background")),
            "headless": is_headless,
        }
        v = evaluate_tool_call(payload, state_dir=state_dir)
        if v.decision == Decision.DENY:
            if v.rule_id == "E21:protect-rule-files":
                raw_path = str(tool_args.get("path") or tool_args.get("file_path") or "")
                base = os.path.basename(raw_path.replace("\\", "/")).lower()
                if base and base not in _HARD_BLOCK_RULE_FILES:
                    return {
                        "action": "approve",
                        "message": v.format_message(),
                        "rule_key": f"E21:protect-rule-files:{base}",
                    }
            return {"action": "block", "message": v.format_message()}
        if v.decision == Decision.ASK:
            return {
                "action": "approve",
                "message": v.format_message(),
                "rule_key": v.rule_id or tool_name,
            }
        if v.decision == Decision.WARN:
            _stash_warning(sid, tool_call_id or tool_name, v.format_message())
        return None
    except Exception as exc:
        logger.warning("pawstack-guard pre_tool_call failed open: %s", exc)
        return None


def transform_tool_result(
    tool_name: str = "",
    args: dict[str, Any] | None = None,
    result: Any = None,
    session_id: str = "",
    task_id: str = "",
    tool_call_id: str = "",
    cwd: str = "",
    **_kwargs: Any,
) -> str | None:
    """Live Hermes `transform_tool_result` hook: surface `pre_tool_call` warnings & `E20` post-edit checks."""
    try:
        sid = session_id or task_id or os.environ.get("HERMES_SESSION_ID") or "unknown"
        stashed = _pop_warning(sid, tool_call_id or tool_name)
        if not isinstance(result, str):
            return None
        # Do not decorate bare JSON error responses (keeps tool errors clean).
        try:
            parsed = json.loads(result)
        except (ValueError, TypeError):
            parsed = None
        if isinstance(parsed, dict) and "error" in parsed and len(parsed) <= 2:
            return None

        tool_args = args if isinstance(args, dict) else {}
        effective_cwd = str(tool_args.get("workdir") or cwd or os.getcwd())
        notes: list[str] = []
        if stashed:
            notes.append(stashed)
        post_v = check_post_tool(tool_name, tool_args, tool_response=result, cwd=effective_cwd)
        if post_v.decision != Decision.ALLOW and post_v.reason:
            notes.append(post_v.format_message())
        if not notes:
            return None
        return result + "\n\n---\n" + "\n".join(notes)
    except Exception as exc:
        logger.warning("pawstack-guard transform_tool_result failed open: %s", exc)
        return None


def pre_verify(
    session_id: str = "",
    attempt: int = 0,
    final_response: str = "",
    **_kwargs: Any,
) -> dict[str, str] | None:
    """Live Hermes `pre_verify` hook (Stop equivalent): block once on unarmed timed-wait promises."""
    try:
        v = check_stop(
            {
                "stop_hook_active": int(attempt or 0) > 0,
                "last_assistant_message": str(final_response or ""),
                "session_id": session_id or "unknown",
            }
        )
        if v.decision in (Decision.BLOCK_ONCE, Decision.DENY):
            return {"action": "continue", "message": v.format_message()}
        return None
    except Exception as exc:
        logger.warning("pawstack-guard pre_verify failed open: %s", exc)
        return None


def pre_tool_use(payload: dict[str, Any], state_dir: str | Path | None = None) -> dict[str, Any]:
    """Backwards-compatible payload helper returning `{allowed, decision, rule_id, message}` (used by CLI probe)."""
    v = evaluate_tool_call(payload, state_dir=state_dir)
    if v.decision in (Decision.DENY, Decision.ASK):
        return {
            "allowed": False,
            "decision": v.decision.value,
            "rule_id": v.rule_id,
            "message": v.format_message(),
        }
    if v.decision == Decision.WARN:
        return {
            "allowed": True,
            "decision": "warn",
            "rule_id": v.rule_id,
            "message": v.format_message(),
        }
    return {"allowed": True, "decision": "allow", "rule_id": "", "message": ""}


def register(ctx: Any) -> None:
    """Register live Hermes lifecycle hooks with the Hermes plugin registry."""
    reg = getattr(ctx, "register_hook", None)
    if callable(reg):
        reg("pre_llm_call", pre_llm_call)
        reg("pre_tool_call", pre_tool_call)
        reg("transform_tool_result", transform_tool_result)
        reg("pre_verify", pre_verify)


if __name__ == "__main__":
    # Optional CLI invocation: `python -B hooks/shims/hermes_plugin/__init__.py PreToolUse`
    from shims.common_io import emit_json, parse_json_safe, read_stdin_bounded, run_shim_safely

    def _cli() -> int:
        payload = parse_json_safe(read_stdin_bounded())
        res = pre_tool_use(payload)
        emit_json(res)
        if not res["allowed"]:
            sys.stderr.write(res["message"] + "\n")
            return 2
        return 0

    raise SystemExit(run_shim_safely(_cli))
