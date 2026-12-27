"""E12 fail-closed /freeze edit boundary guard (adapted from gstack /freeze)."""

from __future__ import annotations

import os
from pathlib import Path

from .shell_parse import host_path
from .state import get_freeze_root
from .types import Verdict, allow, deny


def _canonicalize(path_str: str, cwd: str, platform: str | None = None) -> str | None:
    if not path_str or not path_str.strip():
        return None
    if "\x00" in path_str:
        return None
    translated = host_path(path_str.strip(), platform=platform)
    try:
        expanded = os.path.expanduser(translated)
        if not os.path.isabs(expanded):
            expanded = os.path.join(cwd or os.getcwd(), expanded)
        resolved = os.path.realpath(expanded)
        return os.path.normcase(os.path.normpath(resolved))
    except (OSError, ValueError):
        return None


def check_freeze(
    file_path: str,
    cwd: str,
    session_id: str | None = None,
    freeze_root: str | None = None,
    state_dir: str | Path | None = None,
    platform: str | None = None,
    env: dict[str, str] | None = None,
) -> Verdict:
    """Enforce fail-closed /freeze boundary on file write/edit operations.

    When no freeze boundary is active, allows cleanly.
    When active, ANY missing/unparseable path or path outside the canonicalized
    freeze directory is DENIED (fail-closed).
    """
    active_root = freeze_root if freeze_root is not None else get_freeze_root(
        cwd=cwd, session_id=session_id, base_dir=state_dir, env=env
    )
    if not active_root:
        return allow()

    canon_root = _canonicalize(active_root, cwd=cwd, platform=platform)
    if canon_root is None:
        return deny(
            "E12:freeze-unparseable-root",
            f"Active /freeze boundary `{active_root}` could not be canonicalized (fail-closed).",
            "Re-set /freeze with a valid directory path or run /unfreeze.",
        )

    canon_target = _canonicalize(file_path, cwd=cwd, platform=platform)
    if canon_target is None:
        return deny(
            "E12:freeze-unparseable-target",
            "File edit blocked because /freeze is active and the target path is missing or unparseable (fail-closed).",
            f"Provide a valid path inside `{active_root}` or run /unfreeze.",
        )

    try:
        common = os.path.commonpath([canon_root, canon_target])
    except ValueError:
        # Different Windows drive letters (e.g. C:\ vs D:\).
        return deny(
            "E12:freeze-outside-boundary",
            f"Edit target `{file_path}` is on a different drive than active /freeze boundary `{active_root}`.",
            f"Limit edits to `{active_root}` or run /unfreeze.",
        )

    if common != canon_root:
        return deny(
            "E12:freeze-outside-boundary",
            f"Edit target `{file_path}` is outside active /freeze boundary `{active_root}`.",
            f"Limit edits to `{active_root}` or run /unfreeze.",
        )

    return allow()
