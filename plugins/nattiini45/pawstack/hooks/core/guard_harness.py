"""E26 harness-specific runtime guards: Hermes (patch/loop) & Qoder (edit-reread/prompt/stop-prose)."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import re
from typing import Any

from .shell_parse import host_path
from .state import load_state, update_state
from .types import Verdict, allow, block_once, deny, warn

# Normalized cross-harness tool categories for loop/patch/reread guards.
_READ_TOOLS = frozenset({"read", "read_file", "view_file", "skill_view"})
_EDIT_TOOLS = frozenset({"edit", "patch", "edit_file", "multiedit", "write", "write_file"})
_LOOP_GUARDED_TOOLS = frozenset(
    {
        "read",
        "read_file",
        "search_files",
        "grep",
        "grep_search",
        "skill_view",
        "patch",
        "edit",
        "edit_file",
        "write",
        "write_file",
    }
)

_ACTION_VERBS = re.compile(
    r"\b(fix|implement|build|create|add|update|change|edit|refactor|delete|remove|run|test|deploy|push|commit|merge|open|write|install|check|verify)\b",
    re.IGNORECASE,
)
_PROSE_DECISION_Q = re.compile(
    r"(?:would you like me to|should I|do you want me to|which option|option [AB12]\b|prefer\s+.+\s+or\s+.+\?)",
    re.IGNORECASE,
)


def _norm_path_key(path_str: str, cwd: str, platform: str | None = None) -> str:
    if not path_str:
        return ""
    plat = platform or ("win32" if os.name == "nt" else "posix")
    translated = host_path(path_str, platform=plat)
    abs_p = os.path.abspath(os.path.join(cwd or os.getcwd(), translated)) if not os.path.isabs(translated) else os.path.abspath(translated)
    return os.path.normcase(abs_p)


def _extract_target_path(payload: dict[str, Any]) -> tuple[str, str]:
    cwd = str(payload.get("cwd") or os.getcwd())
    ti = payload.get("tool_input") or payload.get("toolInput") or payload.get("input") or payload
    if not isinstance(ti, dict):
        ti = {}
    p = ti.get("file_path") or ti.get("path") or ti.get("TargetFile") or payload.get("file_path") or payload.get("path") or ""
    return str(p), cwd


# ---------- Hermes: guard_patch & sliding-window guard_loop ----------


def guard_patch(payload: dict[str, Any], platform: str | None = None) -> Verdict:
    """E26 (Hermes): pre-tool patch sanity check accepting BOTH `path` and `file_path` + preserving `cwd` (PR #3 fix)."""
    path_str, cwd = _extract_target_path(payload)
    ti = payload.get("tool_input") or payload.get("toolInput") or payload.get("input") or payload
    if not isinstance(ti, dict):
        ti = {}

    if not path_str.strip():
        return deny(
            "E26:hermes-patch",
            "Patch/edit call is missing a target file path (`path` or `file_path`).",
            "Supply the exact target `path`/`file_path` after reading the relevant slice.",
        )

    old_str = ti.get("old_string") if "old_string" in ti else ti.get("Target")
    new_str = ti.get("new_string") if "new_string" in ti else ti.get("Replacement")
    if isinstance(old_str, str) and isinstance(new_str, str):
        if old_str == new_str:
            return deny(
                "E26:hermes-patch-noop",
                f"No-op patch on `{path_str}`: `old_string` and `new_string` are identical.",
                "Only submit an edit that changes the target text.",
            )
        # Verify anchor exists if file is present on disk.
        full = _norm_path_key(path_str, cwd, platform=platform)
        if full and Path(full).is_file():
            try:
                content = Path(full).read_text(encoding="utf-8", errors="replace")
            except OSError:
                content = ""
            norm_old = old_str.replace("\r\n", "\n").replace("\r", "\n")
            if content and norm_old and norm_old not in content:
                return deny(
                    "E26:hermes-patch-stale",
                    f"Patch anchor was not found in `{path_str}` (stale file view).",
                    "Re-read the bounded target slice of the file before retrying the patch.",
                )
    return allow()


def guard_loop(
    payload: dict[str, Any],
    session_id: str = "unknown",
    state_dir: str | Path | None = None,
    window: int = 8,
    repeat_threshold: int = 3,
    platform: str | None = None,
) -> Verdict:
    """E26 (Hermes): sliding-window loop detector catching BOTH `A->A->A` and alternating `A->B->A->B` loops.

    Fixes all 3 PR #3 defects:
    1. Detects alternating `A->B->A->B` cycles via a sliding window (not just consecutive repeats).
    2. Normalizes tool names across harnesses (`Read`/`read_file`, `Edit`/`patch`, etc.).
    3. Stores state in `tempfile.gettempdir()/pawstack-hooks/` instead of polluting repos.
    """
    tool_raw = str(payload.get("tool_name") or payload.get("toolName") or "").strip()
    tool_norm = tool_raw.lower()
    if tool_norm not in _LOOP_GUARDED_TOOLS:
        return allow()

    path_str, cwd = _extract_target_path(payload)
    ti = payload.get("tool_input") or payload.get("toolInput") or payload.get("input") or {}
    if not isinstance(ti, dict):
        ti = {}
    canonical_tool = (
        "read"
        if tool_norm in _READ_TOOLS
        else "edit"
        if tool_norm in _EDIT_TOOLS
        else "search"
        if tool_norm in ("search_files", "grep", "grep_search")
        else tool_norm
    )
    norm_target = _norm_path_key(path_str, cwd, platform=platform) if path_str else str(ti.get("query") or ti.get("pattern") or "")
    slice_start = ti.get("start_line", ti.get("StartLine", ti.get("offset", "")))
    slice_end = ti.get("end_line", ti.get("EndLine", ti.get("limit", "")))
    edit_sig = ""
    if canonical_tool == "edit":
        old_s = str(ti.get("old_string", ti.get("Target", "")))
        new_s = str(ti.get("new_string", ti.get("Replacement", "")))
        content_s = str(ti.get("content", ""))
        if old_s or new_s or content_s:
            edit_sig = hashlib.sha256(f"{old_s}\x00{new_s}\x00{content_s}".encode("utf-8", errors="replace")).hexdigest()[:12]
    search_sig = ""
    if canonical_tool == "search":
        search_sig = f"{ti.get('pattern', ti.get('query', ''))}:{ti.get('file_glob', '')}"
    fp_raw = f"{canonical_tool}:{norm_target}:{slice_start}:{slice_end}:{edit_sig}:{search_sig}"
    fp = hashlib.sha256(fp_raw.encode("utf-8", errors="replace")).hexdigest()[:16]

    def _mutate(st: dict[str, Any]) -> None:
        hist = list(st.get("history") or [])
        hist.append(fp)
        st["history"] = hist[-window:]

    st = update_state(session_id, _mutate, namespace="loop", base_dir=state_dir)
    hist = list(st.get("history") or [])

    # Trigger if same fingerprint appears >= repeat_threshold in the sliding window,
    # OR if an alternating A->B->A->B cycle (len >= 4) occurs.
    count = hist.count(fp)
    alternating = len(hist) >= 4 and hist[-1] == hist[-3] and hist[-2] == hist[-4] and hist[-1] != hist[-2]
    if count >= repeat_threshold or alternating:
        kind = "alternating A->B->A->B retry cycle" if alternating else f"repeated identical `{canonical_tool}` call ({count}x in last {len(hist)} calls)"
        return deny(
            "E26:loop-guard",
            f"Detected {kind} on `{path_str or norm_target}`.",
            "Stop retrying the same call; change approach, read a different slice/error log, or escalate to the owner.",
        )
    return allow()


# ---------- Qoder: edit_reread, prompt_context, opt-in stop_prose ----------


def check_edit_reread(
    event: str,
    payload: dict[str, Any],
    session_id: str = "unknown",
    state_dir: str | Path | None = None,
    platform: str | None = None,
) -> Verdict:
    """E26 (Qoder): force re-read after a failed edit; clear ONLY when `tool_name` is a Read tool (PR #5 fix)."""
    tool_raw = str(payload.get("tool_name") or payload.get("toolName") or "").strip()
    tool_norm = tool_raw.lower()
    path_str, cwd = _extract_target_path(payload)
    if not path_str:
        return allow()
    key = _norm_path_key(path_str, cwd, platform=platform)

    if event == "PostToolUseFailure" and tool_norm in _EDIT_TOOLS:
        update_state(session_id, lambda s: s.setdefault("stale", {}).__setitem__(key, path_str), namespace="reread", base_dir=state_dir)
        return allow()

    if event == "PostToolUse":
        # CRITICAL PR #5 fix: ONLY clear pending reread when tool_name is actually a Read tool!
        if tool_norm in _READ_TOOLS:
            update_state(session_id, lambda s: s.get("stale", {}).pop(key, None), namespace="reread", base_dir=state_dir)
        return allow()

    if event == "PreToolUse" and tool_norm in _EDIT_TOOLS:
        st = load_state(session_id, namespace="reread", base_dir=state_dir)
        if key in (st.get("stale") or {}):
            return deny(
                "E26:edit-reread",
                f"Previous edit to `{path_str}` failed and the file has not been re-read yet.",
                f"Call `Read` on `{path_str}` first to refresh your view before retrying the edit.",
            )
    return allow()


def check_prompt_context(
    payload: dict[str, Any],
    session_id: str = "unknown",
    state_dir: str | Path | None = None,
) -> Verdict:
    """E26 (Qoder UserPromptSubmit): warn on Retry (identical re-sent prompt) and short questions without action verbs."""
    prompt = str(payload.get("prompt") or payload.get("user_prompt") or "").strip()
    if not prompt:
        return allow()

    prev_st = load_state(session_id, namespace="prompt", base_dir=state_dir)
    last_prompt = str(prev_st.get("last") or "")
    update_state(session_id, lambda s: s.__setitem__("last", prompt), namespace="prompt", base_dir=state_dir)

    notes: list[str] = []
    if last_prompt and prompt == last_prompt:
        notes.append("E26: Identical re-sent prompt detected (likely Retry button) — treat as a retry, NOT as approval or an answer to an earlier question.")
    if prompt.endswith("?") and len(prompt) <= 180 and not _ACTION_VERBS.search(prompt):
        notes.append("E26: Owner sent a short question without an action verb — answer the question directly and stop; a question is not a go to edit/deploy.")

    if not notes:
        return allow()
    return warn("E26:prompt-context", "\n".join(notes))


def check_stop_prose_question(payload: dict[str, Any]) -> Verdict:
    """E26 (Qoder opt-in Stop): block once if turn ends with a prose decision question instead of the ask tool."""
    if not isinstance(payload, dict) or payload.get("stop_hook_active"):
        return allow()
    msg = str(payload.get("last_assistant_message") or "")
    if _PROSE_DECISION_Q.search(msg):
        return block_once(
            "E26:stop-prose-question",
            "Reply asks the owner a decision question in plain prose.",
            "Use the structured ask tool (`AskUserQuestion` / `request_decision`) with your recommended pick first.",
        )
    return allow()
