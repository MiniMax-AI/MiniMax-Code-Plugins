"""Bounded stdin reader and safe fail-open execution wrapper for all hook shims (E11)."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import sys
from typing import Any, Callable

MAX_STDIN_BYTES = 262_144  # 256 KiB hard cap (E11)
_MARKER_START = "<!-- PAWSTACK:START -->"
_MARKER_END = "<!-- PAWSTACK:END -->"
_MARKER_START_RE = re.compile(rf"^{re.escape(_MARKER_START)}$", flags=re.MULTILINE)
_MARKER_END_RE = re.compile(rf"^{re.escape(_MARKER_END)}$", flags=re.MULTILINE)


def extract_marked_block(
    source: str | Path,
    *,
    max_bytes: int | None = 24_576,
    max_chars: int | None = None,
) -> str | None:
    """Return ONLY the `<!-- PAWSTACK:START -->...<!-- PAWSTACK:END -->` block if valid and bounded.

    Accepts a filesystem `Path` or raw text string. Never raises on missing/unreadable files
    or malformed/reversed/duplicate markers; returns `None` instead.
    """
    if isinstance(source, Path):
        try:
            if not source.is_file():
                return None
            raw = source.read_text(encoding="utf-8-sig", errors="replace")
        except OSError:
            return None
    elif isinstance(source, str):
        raw = source
    else:
        return None

    norm = raw.replace("\r\n", "\n").replace("\r", "\n")
    starts = [m.start() for m in _MARKER_START_RE.finditer(norm)]
    ends = [m.end() for m in _MARKER_END_RE.finditer(norm)]
    if len(starts) != 1 or len(ends) != 1 or starts[0] >= ends[0]:
        return None
    block = norm[starts[0] : ends[0]].strip()
    if not block:
        return None
    if max_bytes is not None and len(block.encode("utf-8")) > max_bytes:
        return None
    if max_chars is not None and len(block) > max_chars:
        return None
    return block


def read_stdin_bounded(max_bytes: int = MAX_STDIN_BYTES) -> str:
    """Read up to `max_bytes` from stdin without blocking on an interactive TTY."""
    try:
        if sys.stdin is None or sys.stdin.isatty():
            return ""
        raw = sys.stdin.read(max_bytes + 1)
        if len(raw) > max_bytes:
            return raw[:max_bytes]
        return raw
    except OSError:
        return ""


def parse_json_safe(raw: str) -> dict[str, Any]:
    if not raw or not raw.strip():
        return {}
    try:
        obj = json.loads(raw)
        return obj if isinstance(obj, dict) else {}
    except ValueError:
        return {}


def emit_json(obj: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=True))
    sys.stdout.flush()


def record_touched_file(session_id: str, file_path: str, cwd: str, host_path_fn: Callable[[str], str], state_dir: str | Path | None = None) -> None:
    if not file_path:
        return
    from core.state import update_state

    translated = host_path_fn(file_path)
    abs_p = os.path.abspath(os.path.join(cwd or os.getcwd(), translated))
    def _mut(s: dict[str, Any]) -> None:
        touched = list(s.get("touched") or [])
        if abs_p not in touched:
            touched.append(abs_p)
        s["touched"] = touched
    update_state(session_id, _mut, namespace="session", base_dir=state_dir)


def touched_uncommitted_files(session_id: str, cwd: str, state_dir: str | Path | None = None) -> list[str]:
    from core.shell_parse import git_run
    from core.state import load_state

    st = load_state(session_id, namespace="session", base_dir=state_dir)
    touched = st.get("touched") or []
    if not touched:
        return []
    top = git_run(cwd, "rev-parse", "--show-toplevel")
    if not top:
        return []
    porcelain = git_run(top, "status", "--porcelain", "-z", "--untracked-files=all") or ""
    dirty: set[str] = set()
    for entry in porcelain.split("\0"):
        if len(entry) > 3 and entry[2] == " ":
            dirty.add(os.path.normcase(os.path.abspath(os.path.join(top, entry[3:]))))
    out: list[str] = []
    for p in touched:
        if os.path.normcase(os.path.abspath(p)) in dirty:
            try:
                out.append(os.path.relpath(p, top).replace("\\", "/"))
            except ValueError:
                out.append(os.path.basename(p))
    return out


def agents_md_stop_report(session_id: str, cwd: str, state_dir: str | Path | None = None) -> tuple[list[str], list[str]]:
    """E27 at Stop: lint only when this session wrote a file in the repo.

    Returns (blocking, notes). Blocking = fail-level findings the branch introduced (leak, cap, markers),
    matching pre-pr and pre-commit. Notes = advisory new findings and an unknown-base warning, each shown
    at most once per session.
    """
    try:
        from core import agents_md
        from core.shell_parse import git_run
        from core.state import load_state, update_state

        st = load_state(session_id, namespace="session", base_dir=state_dir)
        touched = st.get("touched") or []
        top = git_run(cwd, "rev-parse", "--show-toplevel")
        if not touched or not top:
            return [], []
        root = os.path.normcase(os.path.abspath(top.strip()))
        if not any(os.path.normcase(os.path.abspath(p)).startswith(root + os.sep) for p in touched):
            return [], []
        notes: list[str] = []
        new, _ = agents_md.lint_and_split(top.strip(), notes=notes)
        blocking = [f.format() for f in new if f.fail]
        notes += [f.format() for f in new if not f.fail]
        shown = set(st.get("e27_shown") or [])
        fresh = [n for n in notes if n not in shown]
        if fresh:
            update_state(session_id, lambda s: s.__setitem__("e27_shown", sorted(shown | set(fresh))), namespace="session", base_dir=state_dir)
        return blocking, fresh
    except Exception:
        return [], []


def agents_md_stop_findings(session_id: str, cwd: str, state_dir: str | Path | None = None) -> list[str]:
    """Blocking E27 findings for shims with no non-blocking Stop channel."""
    return agents_md_stop_report(session_id, cwd, state_dir=state_dir)[0]


def unpushed_commit_count(cwd: str) -> int:
    from core.shell_parse import default_branch, git_run

    top = git_run(cwd, "rev-parse", "--show-toplevel")
    if not top:
        return 0
    n = git_run(top, "rev-list", "--count", "@{upstream}..HEAD")
    if n is not None:
        try:
            return int(n.strip())
        except ValueError:
            return 0
    b = git_run(top, "branch", "--show-current")
    d = default_branch(top)
    if not b or not d or b == d:
        return 0
    n2 = git_run(top, "rev-list", "--count", f"origin/{d}..HEAD")
    try:
        return int((n2 or "0").strip())
    except ValueError:
        return 0


def run_shim_safely(fn: Callable[[], int]) -> int:
    """Outer fail-open boundary so unexpected internal errors never wedge tool execution."""
    try:
        return fn()
    except Exception:
        return 0
