#!/usr/bin/env python3
"""E2/E14/E24 portable git pre-push gate (zero-dep Python 3.10+ stdlib)."""

from __future__ import annotations

import os
from pathlib import Path
import re
import subprocess
import sys
from typing import Mapping

_HOOKS_ROOT = Path(__file__).resolve().parents[1]
if str(_HOOKS_ROOT) not in sys.path:
    sys.path.insert(0, str(_HOOKS_ROOT))

from core.guard_privacy import (
    DEFAULT_CODE_LEAK_PATTERNS,
    added_line_leaks,
    configured_identity,
    find_leak,
    identity_mismatch,
    load_terms,
)
from core.shell_parse import default_branch, git_run

_ZERO_SHA = re.compile(r"^0+$")


def parse_pushed_refs(stdin_text: str) -> list[dict[str, str]]:
    refs: list[dict[str, str]] = []
    for raw in (stdin_text or "").splitlines():
        parts = raw.strip().split()
        if len(parts) == 4:
            refs.append(
                {
                    "local_ref": parts[0],
                    "local_sha": parts[1],
                    "remote_ref": parts[2],
                    "remote_sha": parts[3],
                }
            )
    return refs


def is_default_ref(remote_ref: str, def_branch: str | None) -> bool:
    if def_branch and remote_ref == f"refs/heads/{def_branch}":
        return True
    return bool(re.match(r"^refs/heads/(?:main|master)$", remote_ref or ""))


def _allowed_remote(top: str) -> str | None:
    cfg = git_run(top, "config", "--get", "pawstack.allowedRemote")
    if cfg and cfg.strip():
        return cfg.strip()
    f = Path(top) / ".pawstack" / "allowed-remote"
    try:
        if f.is_file():
            val = f.read_text(encoding="utf-8", errors="replace").strip()
            if val:
                return val.splitlines()[0].strip()
    except OSError:
        pass
    return None


def run_pre_push(
    stdin_text: str,
    remote_name: str = "",
    remote_url: str = "",
    repo_root: str | None = None,
    env: Mapping[str, str] | None = None,
    run_ci_local: bool = True,
) -> list[str]:
    """Run all pre-push checks and return a list of E11 failure messages (empty = pass)."""
    env_map = env if env is not None else os.environ
    top = repo_root or git_run(os.getcwd(), "rev-parse", "--show-toplevel") or os.getcwd()
    fails: list[str] = []

    # 1. Optional allowed-remote check (PR #1).
    allowed_rem = _allowed_remote(top)
    if allowed_rem and remote_name and remote_name != allowed_rem and remote_url != allowed_rem:
        fails.append(
            f"[E14:allowed-remote] Pushing to `{remote_name}` (`{remote_url}`), but repo pins allowed remote `{allowed_rem}`. "
            f"Fix: push to `{allowed_rem}` instead."
        )

    refs = parse_pushed_refs(stdin_text)
    def_b = default_branch(top)
    allow_default = bool(env_map.get("PAWSTACK_ALLOW_DEFAULT_PUSH")) or (
        Path(top) / ".pawstack" / "allow-default-push"
    ).is_file()
    custom_terms = load_terms(top, env=env_map)
    want_ident = configured_identity(top, env=env_map)

    for r in refs:
        local_sha = r["local_sha"]
        remote_ref = r["remote_ref"]
        if _ZERO_SHA.match(local_sha):
            continue  # branch deletion

        # 2. Direct push to default branch.
        if is_default_ref(remote_ref, def_b) and not allow_default:
            fails.append(
                f"[E14:no-push-default] Direct push to `{remote_ref}` is blocked. "
                "Fix: push a feature branch and open a PR (or add `.pawstack/allow-default-push` if intentional)."
            )

        # 3. Branch name privacy check.
        branch_name = remote_ref.removeprefix("refs/heads/")
        branch_leak = find_leak(branch_name, list(custom_terms) + DEFAULT_CODE_LEAK_PATTERNS)
        if branch_leak:
            fails.append(
                f"[E2:branch-leak] {branch_leak['name']} in branch name `{branch_name}`. "
                "Fix: rename the branch before pushing."
            )

        # 4. Scan ONLY commits not yet on any remote (`local_sha --not --remotes`).
        # Fixes BOTH PR #1 (new branch scanning full history) AND PR #6 (merges of main).
        fresh_range = [local_sha, "--not", "--remotes"]

        diff = (
            git_run(top, "log", "-p", "--no-merges", "--unified=0", "--no-color", "--no-ext-diff", "--format=", *fresh_range)
            or ""
        )
        for lk in added_line_leaks(diff, DEFAULT_CODE_LEAK_PATTERNS, custom_terms=custom_terms)[:5]:
            fails.append(
                f"[E2:push-leak] {lk['name']} in `{lk['file']}` (`{lk['match'][:60]}`). "
                "Fix: amend/rewrite the unpushed commit to remove private data before pushing."
            )

        msgs = git_run(top, "log", "--format=%B", *fresh_range) or ""
        msg_leak = find_leak(msgs, list(custom_terms) + DEFAULT_CODE_LEAK_PATTERNS)
        if msg_leak:
            fails.append(
                f"[E2:commit-msg-leak] {msg_leak['name']} in commit message (`{msg_leak['match'][:60]}`). "
                "Fix: amend the commit message before pushing."
            )

        if want_ident:
            authors = (git_run(top, "log", "--format=%an <%ae>", *fresh_range) or "").splitlines()
            for author in dict.fromkeys(a.strip() for a in authors if a.strip()):
                mm = identity_mismatch(author, want_ident)
                if mm:
                    fails.append(
                        f"[E2:commit-identity] Pushed commit author: {mm}. "
                        f"Fix: amend the unpushed commit author to `{want_ident}`."
                    )

    # 5. Local CI parity gate (`.pawstack/ci-local`).
    ci_local_file = Path(top) / ".pawstack" / "ci-local"
    if not fails and run_ci_local and ci_local_file.is_file() and not env_map.get("PAWSTACK_SKIP_CI_LOCAL"):
        try:
            lines = ci_local_file.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            lines = []
        cmd = next((l.strip() for l in lines if l.strip() and not l.strip().startswith("#")), "")
        if cmd:
            sys.stderr.write(f"pawstack pre-push: running local CI gate: {cmd}\n")
            res = subprocess.run(cmd, cwd=top, shell=True)
            if res.returncode != 0:
                fails.append(
                    f"[E24:ci-local] Local CI gate `{cmd}` failed (exit {res.returncode}). "
                    "Fix: fix the local failure before pushing so CI is never the first run."
                )

    return fails


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    remote_name = args[0] if len(args) > 0 else ""
    remote_url = args[1] if len(args) > 1 else ""
    stdin_text = "" if sys.stdin.isatty() else sys.stdin.read(262144)
    fails = run_pre_push(stdin_text, remote_name=remote_name, remote_url=remote_url)
    if fails:
        sys.stderr.write("pawstack pre-push blocked this push:\n")
        for f in fails:
            sys.stderr.write(f"- {f}\n")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
