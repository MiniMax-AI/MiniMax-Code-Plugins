"""E9/E18/E27 Stop hook: timed-wait promises, running background tasks, uncommitted/unpushed work, new AGENTS.md rot."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
from typing import Any, Callable

from .types import Verdict, allow, block_once

# Matches present/future wait promises — deliberately excludes past-tense retrospectives
# ("were still running", "stopped waiting", "was waiting").
_TIMED_WAIT_PROMISE = re.compile(
    r"(?<!stopped\s)(?<!was\s)(?<!were\s)"
    r"\b(?:"
    r"(?:I(?:'ll| will)|we(?:'ll| will))\s+(?:wait|check\s+back|report(?:\s+back)?|update(?:\s+you)?|let\s+you\s+know)"
    r"(?:\s+(?:in|after)\s+(?:\d+|a\s+(?:few|couple(?:\s+of)?)|several|one|two|three|five|ten)\s*(?:s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?))?"
    r"|(?:check\s+back|re-?check|poll\s+again)\s+in\s+(?:\d+|a\s+(?:few|couple(?:\s+of)?)|several)\s*(?:s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?)"
    r"|(?:I(?:'m| am)\s+)?waiting\s+(?:on|for)\b"
    r"|once\s+it\s+(?:finishes|returns|completes)\b"
    r"|when\s+it\s+(?:finishes|completes)\b"
    r")",
    re.IGNORECASE,
)

_PAST_TENSE_STILL_RUNNING = re.compile(r"\b(?:was|were|had\s+been)\s+still\s+running\b", re.IGNORECASE)
_PRESENT_STILL_RUNNING = re.compile(r"\b(?:is|are|'s|'re)\s+still\s+running\b", re.IGNORECASE)


def _extract_running_tasks(raw_tasks: Any) -> list[str]:
    """Safely normalize `background_tasks` whether list, dict, int, None, or malformed (PR #6 bug fix)."""
    items: list[Any] = []
    if isinstance(raw_tasks, list):
        items = raw_tasks
    elif isinstance(raw_tasks, dict):
        # Could be {id: {...}} or a single task dict.
        if any(k in raw_tasks for k in ("status", "id", "description", "command", "name")):
            items = [raw_tasks]
        else:
            items = list(raw_tasks.values())
    else:
        return []

    running: list[str] = []
    for item in items:
        if isinstance(item, dict):
            status = str(item.get("status") or "")
            if not status or re.search(r"run|pending|start|active|queued", status, re.IGNORECASE):
                label = str(item.get("description") or item.get("name") or item.get("command") or item.get("id") or "task")
                running.append(label)
        elif isinstance(item, str) and item.strip():
            running.append(item.strip())
    return running


def _count_collection(val: Any) -> int:
    if isinstance(val, (list, tuple, set)):
        return len(val)
    if isinstance(val, dict):
        return len(val)
    if isinstance(val, int) and not isinstance(val, bool):
        return max(0, val)
    return 0


_BG_TASK_START_RE = re.compile(
    r"running as a background task(?:\s+with\s+task\s+id:\s*([^\s\"']+))?",
    re.IGNORECASE,
)
_BG_TASK_STATUS_RUNNING_RE = re.compile(r"Task:\s*([^\s]+)\s+Status:\s*RUNNING\b", re.IGNORECASE)
_BG_TASK_FINISH_RE = re.compile(
    r"Task\s+id\s+[\"']?([^\s\"']+)[\"']?\s+(?:finished|completed|failed|cancelled|killed)"
    r"|Task:\s*([^\s]+)\s+Status:\s*(?:DONE|FAILED|KILLED|CANCELLED)\b",
    re.IGNORECASE,
)
_ARMED_WAKE_TOOL_RE = re.compile(
    r"\b(?:schedule|cron|timer|swarm_wait|invoke_subagent|run_workflow)\b",
    re.IGNORECASE,
)


def _is_truthy_arg(val: Any) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val != 0
    if isinstance(val, str):
        return val.strip().strip('"').strip("'").lower() in ("1", "true", "yes")
    return False


def _read_last_turn_from_transcript(transcript_path: str, max_tail_bytes: int = 131072) -> tuple[str, bool]:
    """Tail last 128 KiB of an Antigravity JSONL transcript: (last_assistant_text, has_schedule_or_bg)."""
    p = Path(transcript_path)
    if not p.is_file():
        return "", False
    try:
        size = p.stat().st_size
        with p.open("rb") as fh:
            if size > max_tail_bytes:
                fh.seek(size - max_tail_bytes)
            raw = fh.read().decode("utf-8", errors="replace")
    except OSError:
        return "", False

    last_text = ""
    has_timer = False
    active_bg_tasks: set[str] = set()
    for idx, line in enumerate(raw.splitlines()):
        line = line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
        except ValueError:
            continue
        if not isinstance(obj, dict):
            continue
        kind = str(obj.get("type") or obj.get("role") or "").upper()
        if kind in ("USER_INPUT", "USER"):
            last_text = ""
            has_timer = False
            continue

        text = obj.get("text") or obj.get("content") or obj.get("message") or ""
        text_str = text if isinstance(text, str) else ""

        # Track live background tasks started or finished in the transcript (Antigravity reactive wakes).
        for m in _BG_TASK_START_RE.finditer(text_str):
            tid = m.group(1) or str(obj.get("task_id") or obj.get("taskId") or f"step:{obj.get('step_index', idx)}")
            active_bg_tasks.add(tid)
        for m in _BG_TASK_STATUS_RUNNING_RE.finditer(text_str):
            active_bg_tasks.add(m.group(1))
        for m in _BG_TASK_FINISH_RE.finditer(text_str):
            tid = m.group(1) or m.group(2)
            if tid:
                active_bg_tasks.discard(tid)

        step_status = str(obj.get("status") or "").upper()
        if step_status in ("RUNNING", "IN_PROGRESS", "PENDING"):
            tid_raw = str(obj.get("task_id") or obj.get("taskId") or "")
            if not tid_raw:
                m_start = _BG_TASK_START_RE.search(text_str)
                tid_raw = (m_start.group(1) if m_start and m_start.group(1) else "") or f"step:{obj.get('step_index', idx)}"
            active_bg_tasks.add(tid_raw)

        # Detect schedule / timer / subagent / workflow / daemon run_command calls in the current turn.
        tool_calls = obj.get("tool_calls") or obj.get("toolCalls") or []
        if isinstance(tool_calls, list):
            for tc in tool_calls:
                name = str((tc.get("name") if isinstance(tc, dict) else tc) or "")
                if _ARMED_WAKE_TOOL_RE.search(name):
                    has_timer = True
                    continue
                if name.lower() == "run_command" and isinstance(tc, dict):
                    tc_args = tc.get("args") or tc.get("arguments") or {}
                    if isinstance(tc_args, dict) and any(
                        _is_truthy_arg(tc_args.get(k)) for k in ("IsDaemon", "is_daemon", "background", "run_in_background")
                    ):
                        has_timer = True

        if text_str.strip() and kind not in ("GENERIC", "TOOL", "TOOL_RESULT", "SYSTEM", "SYSTEM_MESSAGE"):
            last_text = text_str
    return last_text, (has_timer or bool(active_bg_tasks))


def _claims_waiting(text: str) -> bool:
    if not text:
        return False
    if _TIMED_WAIT_PROMISE.search(text):
        return True
    if _PRESENT_STILL_RUNNING.search(text) and not _PAST_TENSE_STILL_RUNNING.search(text):
        return True
    return False


def check_stop(
    payload: dict[str, Any],
    touched_uncommitted: Callable[[], list[str]] | None = None,
    unpushed_commits: Callable[[], int] | None = None,
    agents_md_findings: Callable[[], list[str]] | None = None,
) -> Verdict:
    """Evaluate Stop hook across Claude Code, Antigravity, Qoder, and ZCode payloads.

    Always returns ALLOW when `stop_hook_active` or `continuationActive` is true
    so the hook blocks at most once per turn.
    """
    if not isinstance(payload, dict):
        return allow()
    if payload.get("stop_hook_active") or payload.get("continuationActive"):
        return allow()

    reasons: list[str] = []
    fixes: list[str] = []
    rule_ids: list[str] = []

    # 1. Running background tasks (PR #6 Stop check, resilient to non-array payloads).
    running = _extract_running_tasks(payload.get("background_tasks"))
    if running:
        rule_ids.append("E18:running-bg-tasks")
        reasons.append(f"{len(running)} background task(s) still running ({'; '.join(running[:5])})")
        fixes.append("Stop each job or confirm it has a hard stop and name it explicitly in your report.")

    # 2. Unarmed waiting promise (PR #2 E12 + PR #7 check-wait-promise.py).
    last_msg = str(payload.get("last_assistant_message") or "")
    has_armed_wake = bool(running) or _count_collection(payload.get("session_crons")) > 0
    transcript = payload.get("transcriptPath")
    if isinstance(transcript, str) and transcript.strip():
        t_text, t_timer = _read_last_turn_from_transcript(transcript)
        if not last_msg:
            last_msg = t_text
        if t_timer:
            has_armed_wake = True

    if _claims_waiting(last_msg) and not has_armed_wake:
        rule_ids.append("E18:unarmed-wait-promise")
        reasons.append("Reply promises to wait or check back later, but no background task or schedule timer is armed to wake you")
        fixes.append("Invoke a real timer/schedule or background watcher with a timeout, or state plainly that nothing will wake automatically.")

    # 3. Touched uncommitted files & unpushed commits (PR #6 H/E9).
    dirty = touched_uncommitted() if touched_uncommitted else []
    if dirty:
        rule_ids.append("E9:uncommitted-edits")
        suffix = ", ..." if len(dirty) > 6 else ""
        reasons.append(f"{len(dirty)} file(s) you edited are uncommitted ({', '.join(dirty[:6])}{suffix})")
        fixes.append("Commit the completed files by name or list them explicitly as intentional WIP in your report.")

    unpushed = unpushed_commits() if unpushed_commits else 0
    if unpushed > 0:
        rule_ids.append("E9:unpushed-commits")
        reasons.append(f"{unpushed} commit(s) on this branch are not pushed")
        fixes.append("Push the branch if ready, or note the unpushed commits explicitly.")

    # 4. E27: fail-level AGENTS.md rot this branch introduced (leak, cap, markers); advisory and older findings never block.
    agents = agents_md_findings() if agents_md_findings else []
    if agents:
        rule_ids.append("E27:agents-md")
        suffix = "; ..." if len(agents) > 3 else ""
        reasons.append(f"{len(agents)} new AGENTS.md finding(s) from this branch ({'; '.join(agents[:3])}{suffix})")
        fixes.append("Remove the leaked value, repair the PAWSTACK markers so one pair remains, or trim the file under the 8 KB cap; `cli_gate.py agents-md` lists every finding.")

    if not reasons:
        return allow()
    return block_once(
        ",".join(dict.fromkeys(rule_ids)),
        "; ".join(reasons) + ".",
        " ".join(dict.fromkeys(fixes)),
    )
