"""E7/E21/E22 protected owner-rule guard, run-receipt validator, and handoff consistency guard."""

from __future__ import annotations

import os
from pathlib import Path
import re
from typing import Any, Iterable

from .shell_parse import git_run, host_path
from .types import Verdict, allow, deny

PROTECTED_BASENAMES = frozenset(
    {
        "soul.md",
        "claude.md",
        "agents.md",
        "gemini.md",
        "tool-policy.toml",
        "worker.md",
        "rules-table.md",
    }
)
_PROTECTED_SUBPATHS = (
    re.compile(r"(?:^|/)contracts/[^/]+\.md$", re.IGNORECASE),
    re.compile(r"(?:^|/)\.agents/rules/[^/]+\.md$", re.IGNORECASE),
    re.compile(r"(?:^|/)\.hermes/(?:soul\.md|tool-policy\.toml|agents\.md)$", re.IGNORECASE),
    re.compile(r"(?:^|/)\.gemini/(?:config/gemini\.md|antigravity/[^/]+\.md)$", re.IGNORECASE),
    re.compile(r"(?:^|/)\.claude/claude\.md$", re.IGNORECASE),
)
_SHA256_RE = re.compile(r"^[0-9a-fA-F]{64}$")


def _extract_path_and_cwd(payload: dict[str, Any], default_cwd: str = "") -> tuple[str, str]:
    """Accept both Hermes `path` and Claude/Qoder/Antigravity `file_path`, preserving top-level `cwd`."""
    cwd = str(payload.get("cwd") or default_cwd or os.getcwd())
    ti = payload.get("tool_input") or payload.get("toolInput") or payload.get("input") or payload
    if not isinstance(ti, dict):
        ti = {}
    path_val = (
        ti.get("file_path")
        or ti.get("path")
        or ti.get("Path")
        or ti.get("TargetFile")
        or payload.get("file_path")
        or payload.get("path")
        or ""
    )
    return str(path_val), cwd


def is_protected_rule_path(file_path: str, cwd: str = "", platform: str | None = None) -> bool:
    """Case-insensitive basename, nested subpath, and home-directory rule-file check (PR #3 fixes)."""
    if not file_path or not file_path.strip():
        return False
    plat = platform or ("win32" if os.name == "nt" else "posix")
    expanded = os.path.expanduser(host_path(file_path.strip(), platform=plat))
    norm = expanded.replace("\\", "/")
    base = os.path.basename(norm).lower()
    if base in PROTECTED_BASENAMES:
        return True
    if any(rx.search(norm) for rx in _PROTECTED_SUBPATHS):
        return True
    # Also test relative to cwd if path is inside cwd.
    if cwd:
        try:
            abs_p = os.path.abspath(os.path.join(cwd, expanded)) if not os.path.isabs(expanded) else os.path.abspath(expanded)
            rel = os.path.relpath(abs_p, cwd).replace("\\", "/")
            if not rel.startswith("..") and any(rx.search(rel) for rx in _PROTECTED_SUBPATHS):
                return True
        except ValueError:
            pass
    return False


def check_rule_write(
    payload: dict[str, Any],
    approved: bool | None = None,
    platform: str | None = None,
) -> Verdict:
    """E21: block unapproved writes to owner rule files across basenames, nested paths, and home dirs."""
    path_str, cwd = _extract_path_and_cwd(payload)
    is_approved = approved if approved is not None else bool(payload.get("approved"))
    if is_approved or not path_str:
        return allow()
    if is_protected_rule_path(path_str, cwd=cwd, platform=platform):
        return deny(
            "E21:protect-rule-files",
            f"Unapproved modification of protected owner rule file `{path_str}`.",
            "Show the proposed diff to the owner and get explicit approval before editing owner rule files.",
        )
    return allow()


def validate_run_receipt(receipt: dict[str, Any]) -> Verdict:
    """E7: validate completion run-receipt JSON.

    Fixes PR #3 self-contradiction: `artifact_hash: ""` (empty string) is explicitly
    VALID (matching `templates/run-receipt.json`), while any non-empty hash must be a
    valid 64-character SHA-256 hex digest.
    """
    if not isinstance(receipt, dict):
        return deny(
            "E7:run-receipt",
            "Run receipt is not a JSON object.",
            "Populate `templates/run-receipt.json` with verified head_sha, command, exit_code, status, and timestamp.",
        )

    reasons: list[str] = []
    rev = receipt.get("head_sha") or receipt.get("revision")
    if not isinstance(rev, str) or not rev.strip():
        reasons.append("missing required field `head_sha` or `revision`")
    for req in ("command", "status", "timestamp"):
        val = receipt.get(req)
        if not isinstance(val, str) or not val.strip():
            reasons.append(f"missing required field `{req}`")
    if "exit_code" not in receipt or not isinstance(receipt.get("exit_code"), int) or isinstance(receipt.get("exit_code"), bool):
        reasons.append("missing integer `exit_code`")

    # Allow empty string `""` or omitted `artifact_hash`; validate only when non-empty.
    if "artifact_hash" in receipt and receipt["artifact_hash"] is not None:
        ah = receipt["artifact_hash"]
        if not isinstance(ah, str):
            reasons.append("`artifact_hash` must be a string (64-hex SHA-256 or empty string)")
        elif ah != "" and not _SHA256_RE.match(ah):
            reasons.append("non-empty `artifact_hash` must be a 64-character SHA-256 hex digest")

    status = str(receipt.get("status") or "").lower()
    if status in ("done", "pass", "passed", "success"):
        if receipt.get("exit_code") != 0:
            reasons.append(f"status is `{status}` but `exit_code` is {receipt.get('exit_code')}")
        failed_tasks = receipt.get("failed_tasks") or []
        if isinstance(failed_tasks, list) and len(failed_tasks) > 0:
            reasons.append(f"status is `{status}` with {len(failed_tasks)} failed task(s)")
        tasks = receipt.get("tasks")
        if isinstance(tasks, list):
            bad_tasks = [
                str(t.get("id") or t)
                for t in tasks
                if isinstance(t, dict)
                and str(t.get("status") or "").lower() not in {"done", "pass", "passed", "success"}
            ]
            if bad_tasks:
                reasons.append(f"non-passing task(s) in receipt: {', '.join(bad_tasks[:5])}")
        reviewers = receipt.get("reviewers")
        if isinstance(reviewers, list):
            bad_reviewers = [
                str(r.get("id") or r)
                for r in reviewers
                if isinstance(r, dict)
                and str(r.get("status") or "").lower() not in {"healthy", "passed", "approved"}
            ]
            if bad_reviewers:
                reasons.append(f"unhealthy/unapproved reviewer(s) in receipt: {', '.join(bad_reviewers[:5])}")
        t_count = receipt.get("tests_run") if "tests_run" in receipt else receipt.get("test_count")
        if isinstance(t_count, int) and not isinstance(t_count, bool) and t_count == 0 and receipt.get("allow_zero_tests") is not True:
            reasons.append("PL-2 zero-run-green: test count is 0 on a passing receipt")

    if reasons:
        return deny(
            "E7:run-receipt",
            "Invalid completion run receipt: " + "; ".join(reasons) + ".",
            "Fix the failing check or receipt fields and re-run `cli_gate.py receipt <file>`.",
        )
    return allow()


def check_handoff_consistency(
    repo_root: str,
    staged_files: Iterable[str] | None = None,
    deleted_files: Iterable[str] | None = None,
) -> Verdict:
    """E22: verify staged `HANDOFF.md` is non-empty and structured, without crashing on `git rm HANDOFF.md` (PR #3 fix)."""
    if staged_files is None or deleted_files is None:
        raw = git_run(repo_root, "diff", "--cached", "--name-status") or ""
        s_list: list[str] = []
        d_list: list[str] = []
        for line in raw.splitlines():
            parts = line.split("\t")
            if len(parts) < 2:
                continue
            code, path = parts[0], parts[-1]
            if code.startswith("D"):
                d_list.append(path)
            else:
                s_list.append(path)
        staged = s_list
        deleted = set(d_list)
    else:
        staged = list(staged_files)
        deleted = set(deleted_files)

    handoff_deleted = [p for p in deleted if os.path.basename(p).lower() == "handoff.md"]
    if handoff_deleted:
        # Clean block instead of uncaught ENOENT crash on fs.statSync!
        return deny(
            "E22:handoff-deleted",
            f"Staged deletion of `{handoff_deleted[0]}` removes the active handoff record.",
            "Keep or supersede `HANDOFF.md` with the new resume state rather than deleting it alongside live changes.",
        )

    handoff_staged = [p for p in staged if os.path.basename(p).lower() == "handoff.md"]
    for rel in handoff_staged:
        # Read staged blob first (falls back to working tree if no git index in unit test).
        blob = git_run(repo_root, "show", f":{rel}")
        if blob is None:
            p = Path(repo_root) / rel
            if not p.is_file():
                return deny(
                    "E22:handoff-missing",
                    f"Staged handoff `{rel}` cannot be read from index or working tree.",
                    "Write a populated handoff using `templates/handoff.md` and re-stage it.",
                )
            try:
                blob = p.read_text(encoding="utf-8", errors="replace")
            except OSError:
                blob = ""
        if not blob.strip():
            return deny(
                "E22:handoff-empty",
                f"Staged handoff `{rel}` is empty.",
                "Populate resume point, branch/SHA, verification state, and open decisions (`templates/handoff.md`).",
            )
        if not re.search(r"(?:resume|next\s+step|status|branch|head|sha)", blob, re.IGNORECASE):
            return deny(
                "E22:handoff-incomplete",
                f"Staged handoff `{rel}` lacks resume point / branch / status fields.",
                "Include resume point, git branch/SHA, and verification state per `templates/handoff.md`.",
            )
    return allow()
