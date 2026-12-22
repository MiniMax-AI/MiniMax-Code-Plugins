"""Opt-in hook wiring for pawlearn: reviewable fragments merged into a settings file the owner names.

Only events the host documents are wired. Entries are recognised by their pawlearn command, so
apply is idempotent and unwire removes exactly what apply added; unrelated hooks and keys stay.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

MARK = "/pawlearn.py\" event "
HOSTS: dict[str, dict[str, Any]] = {
    "claude-code": {
        "learn": [("PreToolUse", "Bash", 5), ("PostToolUse", "Bash", 5), ("PostToolUseFailure", "Bash", 5),
                  ("UserPromptSubmit", None, 5)],
        "housekeep": [("SessionEnd", None, 10)],
        "source": "code.claude.com/docs/en/hooks (PostToolUse = success, PostToolUseFailure = failure, SessionEnd)",
    },
    "workbuddy": {
        "learn": [("PreToolUse", "Bash", 10), ("PostToolUse", "Bash", 10)],
        "housekeep": [],
        "source": "adapters/workbuddy/manifest.json wiring only; other events unverified for this host",
    },
}


def _cmd(python: str, shim: str, event: str, host: str) -> str:
    return f'{python} -B "{shim}" event {event} --host {host}'


_UNSAFE = re.compile(r'["$`!\n\r;&|<>(){}*?\'\\]')


def fragment(host: str, python: str, shim: str, learn: bool, housekeep: bool) -> dict[str, Any]:
    if _UNSAFE.search(shim.replace("\\", "/")) or not re.fullmatch(r"[A-Za-z0-9_./:\\-]+", python):
        raise ValueError("interpreter or hook path holds shell-special characters; install pawstack under a plain path")
    spec = HOSTS[host]
    if housekeep and not spec["housekeep"]:
        raise ValueError(f"{host} has no verified session-end event; use the CLI: pawlearn housekeep --session <id> --root <dir> (report-only)")
    hooks: dict[str, list[dict[str, Any]]] = {}
    for ev, matcher, timeout in (spec["learn"] if learn else []) + (spec["housekeep"] if housekeep else []):
        entry: dict[str, Any] = {"hooks": [{"type": "command", "command": _cmd(python, shim, ev, host), "timeout": timeout}]}
        if matcher:
            entry["matcher"] = matcher
        hooks.setdefault(ev, []).append(entry)
    return {"hooks": hooks}


def _load(path: Path) -> dict[str, Any]:
    if path.is_symlink():
        raise ValueError(f"{path.name} is a symlink: pass the real file it points to")
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        raise ValueError(f"{path.name} is not valid JSON: {exc}") from exc
    if not isinstance(data, dict) or not isinstance(data.get("hooks", {}), dict):
        raise ValueError(f"{path.name} is not a settings object with a hooks object")
    return data


def _write(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    mode = path.stat().st_mode & 0o777 if path.exists() else 0o600
    tmp = path.with_name(path.name + ".pawlearn-tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    os.chmod(tmp, mode)
    tmp.replace(path)


def apply(path: Path, frag: dict[str, Any]) -> dict[str, Any]:
    data = _load(path)
    if "hooks" not in data and frag["hooks"]:
        data["_pawlearn_added_hooks_key"] = True
    hooks = data.setdefault("hooks", {})
    added = 0
    mine = list(data.get("_pawlearn_added", []))
    for ev, entries in frag["hooks"].items():
        groups = hooks.setdefault(ev, [])
        present = {h.get("command") for g in groups if isinstance(g, dict) for h in g.get("hooks", []) if isinstance(h, dict)}
        for e in entries:
            cmd = e["hooks"][0]["command"]
            if cmd not in present:
                groups.append(e)
                mine.append(cmd)
                added += 1
        if not groups:
            del hooks[ev]
    if mine:
        data["_pawlearn_added"] = sorted(set(mine))
    _write(path, data)
    return {"settings": str(path), "added": added}


def unwire(path: Path) -> dict[str, Any]:
    data = _load(path)
    had_hooks = "hooks" in data
    ours_cmds = set(data.pop("_pawlearn_added", []) or [])
    hooks = data.get("hooks")
    removed = 0
    if isinstance(hooks, dict):
        for ev in list(hooks):
            keep = []
            for g in hooks[ev] if isinstance(hooks[ev], list) else []:
                hs = g.get("hooks", []) if isinstance(g, dict) else []
                mine = [h for h in hs if isinstance(h, dict) and h.get("command") in ours_cmds]
                removed += len(mine)
                rest = [h for h in hs if h not in mine]
                if rest:
                    keep.append({**g, "hooks": rest})
                elif not mine:
                    keep.append(g)
            if keep:
                hooks[ev] = keep
            else:
                del hooks[ev]
    ours = data.pop("_pawlearn_added_hooks_key", None)
    if ours and had_hooks and not hooks:
        del data["hooks"]
    if (removed or ours or ours_cmds) and path.exists():
        _write(path, data)
    return {"settings": str(path), "removed": removed}
