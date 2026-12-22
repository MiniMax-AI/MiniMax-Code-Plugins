"""Housekeeper (report-only): list finished scratch a session owns; never delete anything.

A scratch dir is owned when it holds a regular-file marker .pawstack-scratch.json written by
new_scratch() for a session. A sweep lists that session's finished dirs as cleanup candidates and
everything else for review. Nothing in this module removes files or writes the config; deletion is
deferred to a separate change.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import time
from typing import Any

MARKER = ".pawstack-scratch.json"
ACTIVE = ".pawstack-active"


def _sid(session: str) -> str:
    return hashlib.sha256(("s:" + session).encode("utf-8")).hexdigest()[:12]


def scratch_root(explicit: str | None = None) -> Path | None:
    raw = explicit or os.environ.get("PAWSTACK_SCRATCH_ROOT")
    return Path(raw).expanduser() if raw else None


def _optin_file() -> Path:
    return Path.home() / ".pawstack" / "housekeep.json"


def _root_problem(root: Path) -> str | None:
    if not root.is_absolute() or root.is_symlink() or not root.is_dir():
        return "scratch root must be an existing real directory given as an absolute path"
    real = root.resolve()
    home = Path.home().resolve()
    if real in (Path(real.anchor), home) or home.is_relative_to(real):
        return "refusing a root that is /, home or an ancestor of home"
    if _inside_git(real):
        return "refusing a root inside a git checkout or git directory"
    return None


def _inside_git(real: Path) -> bool:
    for d in (real, *real.parents):
        if (d / ".git").exists() or ((d / "HEAD").is_file() and (d / "objects").is_dir() and (d / "refs").is_dir()):
            return True
    try:
        r = subprocess.run(["git", "-C", str(real), "rev-parse", "--is-inside-work-tree", "--is-inside-git-dir"],
                           capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return False
    return r.returncode == 0 and "true" in r.stdout


def _read_regular(p: Path, limit: int = 65536) -> str | None:
    """Read a small regular file without following a symlink or blocking on a FIFO or device."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    try:
        fd = os.open(str(p), flags)
    except OSError:
        return None
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            return None
        return os.read(fd, limit).decode("utf-8", errors="replace")
    except OSError:
        return None
    finally:
        os.close(fd)


def machine_optin_root() -> Path | None:
    """Scratch root for session-end reports, read from a hand-written ~/.pawstack/housekeep.json.

    Read-only: a symlinked or non-regular file is ignored, and nothing here ever writes it.
    """
    raw_text = _read_regular(_optin_file())
    if raw_text is None:
        return None
    try:
        data = json.loads(raw_text)
    except ValueError:
        return None
    raw = data.get("scratch_root") if isinstance(data, dict) else None
    if not isinstance(raw, str) or not raw:
        return None
    root = Path(raw)
    return None if _root_problem(root) else root


def new_scratch(root: Path, session: str, purpose: str = "run") -> Path:
    root.mkdir(parents=True, exist_ok=True)
    d = root / f"{''.join(c if c.isalnum() or c in '-_' else '-' for c in purpose)[:32]}-{_sid(session)[:6]}-{int(time.time())}-{os.urandom(3).hex()}"
    d.mkdir()
    (d / MARKER).write_text(json.dumps({"session": _sid(session), "created": int(time.time()), "purpose": purpose[:64]}) + "\n", encoding="utf-8")
    return d


def _git_dirty(path: Path) -> str | None:
    for head in path.rglob("HEAD"):
        g = head.parent
        if (g / "objects").is_dir() and (g / "refs").is_dir() and g.name != ".git":
            return "holds a bare git repository: review"
    for p in [path, *[x for x in path.rglob(".git")]]:
        g = p if p.name == ".git" else p / ".git"
        if not g.exists():
            continue
        top = g.parent
        try:
            st = subprocess.run(["git", "-C", str(top), "status", "--porcelain", "--ignored"], capture_output=True, text=True, timeout=5)
            un = subprocess.run(["git", "-C", str(top), "rev-list", "-n", "1", "HEAD", "--branches", "--tags", "--not", "--remotes"],
                                capture_output=True, text=True, timeout=5)
            sh = subprocess.run(["git", "-C", str(top), "stash", "list"], capture_output=True, text=True, timeout=5)
        except (OSError, subprocess.SubprocessError):
            return "git state unreadable"
        if st.returncode != 0 or st.stdout.strip():
            return "holds a git tree with uncommitted, untracked or ignored files"
        if un.returncode != 0 or un.stdout.strip() or sh.stdout.strip():
            return "holds unpushed commits"
    return None


def _pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except (PermissionError, OSError):
        return True


def classify(root: Path, session: str) -> list[dict[str, Any]]:
    """Return one entry per child of root: action candidate|keep with a reason. Never modifies anything."""
    try:
        return _classify(root, session)
    except OSError as exc:
        return [{"path": str(root), "action": "keep", "reason": f"scratch root changed during scan ({type(exc).__name__}): review"}]


def _classify(root: Path, session: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if not root.is_dir() or root.is_symlink():
        return out
    real_root = root.resolve()
    me = _sid(session)
    for child in sorted(root.iterdir()):
        e: dict[str, Any] = {"path": str(child), "action": "keep"}
        out.append(e)
        if child.is_symlink():
            e["reason"] = "symlink (never followed)"
            continue
        if not child.is_dir():
            e["reason"] = "loose file of unclear ownership: review"
            continue
        try:
            if child.resolve().parent != real_root:
                e["reason"] = "resolves outside scratch root"
                continue
        except OSError:
            e["reason"] = "unresolvable"
            continue
        m = child / MARKER
        text = _read_regular(m)
        if text is None:
            e["reason"] = "no ownership marker: unclear ownership, review"
            continue
        try:
            meta = json.loads(text)
        except ValueError:
            meta = None
        if not isinstance(meta, dict):
            e["reason"] = "unreadable marker: review"
            continue
        if meta.get("session") != me:
            e["reason"] = "owned by another session (may be active)"
            continue
        act = child / ACTIVE
        if os.path.lexists(act):
            try:
                pid = int((_read_regular(act) or "").strip() or "-1")
            except ValueError:
                pid = -1
            if pid < 0:
                e["reason"] = "unreadable active lock: review"
                continue
            if pid and _pid_alive(pid):
                e["reason"] = "active lock held by a live process"
                continue
        escapes = []
        foreign = None
        for dp, dns, fns in os.walk(child, followlinks=False):
            if os.path.ismount(dp):
                foreign = "contains a mount point: review"
                break
            if dp != str(child) and MARKER in dns:
                foreign = "holds nested scratch of another or unknown owner: review"
                break
            if dp != str(child) and MARKER in fns:
                try:
                    inner = json.loads(_read_regular(Path(dp) / MARKER) or "")
                except ValueError:
                    inner = None
                if (Path(dp) / MARKER).is_symlink() or not isinstance(inner, dict) or inner.get("session") != me:
                    foreign = "holds nested scratch of another or unknown owner: review"
                    break
            for n in dns + fns:
                p = Path(dp) / n
                if p.is_symlink():
                    try:
                        tgt = p.resolve()
                    except OSError:
                        tgt = None
                    if tgt is None or not str(tgt).startswith(str(child.resolve()) + os.sep):
                        escapes.append(n)
        if foreign:
            e["reason"] = foreign
            continue
        dirty = _git_dirty(child)
        if dirty:
            e["reason"] = dirty
            continue
        e["action"] = "candidate"
        e["reason"] = "owned by this session, finished: cleanup candidate" + (
            f"; holds {len(escapes)} symlink(s) pointing outside it" if escapes else "")
    return out


def sweep(root: Path, session: str) -> dict[str, Any]:
    """Report-only sweep: list this session's finished scratch as candidates; delete nothing."""
    try:
        plan = classify(root, session)
        problem = _root_problem(root)
    except OSError as exc:
        return {"report_only": True, "candidates": [],
                "review": [{"path": str(root), "action": "keep", "reason": f"scratch root changed during scan ({type(exc).__name__}): review"}]}
    candidates, review = [], []
    for e in plan:
        if e["action"] == "candidate" and problem:
            e["action"], e["reason"] = "keep", f"not listed: {problem}"
        (candidates if e["action"] == "candidate" else review).append(e)
    return {"report_only": True, "candidates": candidates, "review": review}
