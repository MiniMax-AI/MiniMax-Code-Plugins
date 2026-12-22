"""Atomic session state under system temp dir, plus freeze and spend helpers."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
from typing import Any, Callable


_SAFE_SID = re.compile(r"[^A-Za-z0-9_-]+")


def sanitize_session_id(session_id: str | None) -> str:
    """Sanitize any harness session ID into a safe single filename component."""
    raw = str(session_id or "unknown").strip()
    cleaned = _SAFE_SID.sub("_", raw).strip("_")
    if not cleaned:
        digest = hashlib.sha256(raw.encode("utf-8", errors="replace")).hexdigest()[:16]
        return f"sid_{digest}"
    if len(cleaned) > 64:
        digest = hashlib.sha256(raw.encode("utf-8", errors="replace")).hexdigest()[:12]
        return f"{cleaned[:50]}_{digest}"
    return cleaned


def state_root(base_dir: str | Path | None = None) -> Path:
    root = Path(base_dir) if base_dir is not None else Path(tempfile.gettempdir()) / "pawstack-hooks"
    root.mkdir(parents=True, exist_ok=True)
    return root


def state_path(session_id: str | None, namespace: str = "session", base_dir: str | Path | None = None) -> Path:
    safe_ns = sanitize_session_id(namespace)
    safe_sid = sanitize_session_id(session_id)
    return state_root(base_dir) / f"{safe_ns}-{safe_sid}.json"


def load_state(
    session_id: str | None,
    namespace: str = "session",
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    path = state_path(session_id, namespace=namespace, base_dir=base_dir)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def update_state(
    session_id: str | None,
    mutator: Callable[[dict[str, Any]], None],
    namespace: str = "session",
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Read-modify-write JSON state atomically via temp file + os.replace."""
    path = state_path(session_id, namespace=namespace, base_dir=base_dir)
    data = load_state(session_id, namespace=namespace, base_dir=base_dir)
    mutator(data)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=True), encoding="utf-8")
    os.replace(tmp, path)
    return data


def _repo_key(cwd: str) -> str:
    norm = os.path.normcase(os.path.realpath(cwd or os.getcwd()))
    return "repo_" + hashlib.sha256(norm.encode("utf-8", errors="replace")).hexdigest()[:16]


def get_freeze_root(
    cwd: str,
    session_id: str | None = None,
    base_dir: str | Path | None = None,
    env: dict[str, str] | None = None,
) -> str | None:
    """Return active /freeze directory if configured via env, repo file, or temp state."""
    env_map = env if env is not None else os.environ
    env_dir = (env_map.get("PAWSTACK_FREEZE_DIR") or "").strip()
    if env_dir:
        return env_dir
    if cwd:
        repo_freeze_json = Path(cwd) / ".pawstack" / "freeze.json"
        if repo_freeze_json.is_file():
            try:
                parsed = json.loads(repo_freeze_json.read_text(encoding="utf-8-sig"))
                if isinstance(parsed, dict):
                    val = parsed.get("freeze_dir") or parsed.get("dir") or parsed.get("path")
                    if isinstance(val, str) and val.strip():
                        return val.strip()
            except (OSError, ValueError):
                return None
        repo_freeze = Path(cwd) / ".pawstack" / "freeze"
        if repo_freeze.is_file():
            try:
                content = repo_freeze.read_text(encoding="utf-8").strip()
                if content:
                    return content.splitlines()[0].strip()
            except OSError:
                return None
    if session_id and session_id != "unknown":
        st = load_state(session_id, namespace="freeze", base_dir=base_dir)
        val = st.get("freeze_dir")
        if isinstance(val, str) and val.strip():
            return val.strip()
    if cwd:
        st_repo = load_state(_repo_key(cwd), namespace="freeze", base_dir=base_dir)
        val_repo = st_repo.get("freeze_dir")
        if isinstance(val_repo, str) and val_repo.strip():
            return val_repo.strip()
    return None


def set_freeze_root(
    freeze_dir: str,
    session_id: str | None = None,
    cwd: str | None = None,
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    key = session_id if (session_id and session_id != "unknown") else _repo_key(cwd or os.getcwd())
    return update_state(
        key,
        lambda s: s.__setitem__("freeze_dir", freeze_dir),
        namespace="freeze",
        base_dir=base_dir,
    )


def clear_freeze_root(
    session_id: str | None = None,
    cwd: str | None = None,
    base_dir: str | Path | None = None,
) -> dict[str, Any]:
    key = session_id if (session_id and session_id != "unknown") else _repo_key(cwd or os.getcwd())
    return update_state(
        key,
        lambda s: s.pop("freeze_dir", None),
        namespace="freeze",
        base_dir=base_dir,
    )


def load_spend_ledger(cwd: str) -> tuple[Path | None, dict[str, Any] | None]:
    """Locate `.pawstack/spend.json` (fallback `.claude/spend.json`) and parse it."""
    if not cwd:
        return None, None
    for rel in ((".pawstack", "spend.json"), (".claude", "spend.json")):
        p = Path(cwd).joinpath(*rel)
        if p.is_file():
            try:
                raw = p.read_text(encoding="utf-8-sig")
                data = json.loads(raw)
                return p, data if isinstance(data, dict) else {}
            except (OSError, ValueError):
                return p, {}
    return None, None
