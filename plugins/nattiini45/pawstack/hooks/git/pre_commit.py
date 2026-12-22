#!/usr/bin/env python3
"""E2/E9/E19/E22/E24 portable git pre-commit gate (zero-dep Python 3.10+ stdlib)."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import sys
from typing import Mapping

_HOOKS_ROOT = Path(__file__).resolve().parents[1]
if str(_HOOKS_ROOT) not in sys.path:
    sys.path.insert(0, str(_HOOKS_ROOT))

from core.agents_md import RULES_BASENAMES, lint_and_split
from core.guard_privacy import (
    DEFAULT_CODE_LEAK_PATTERNS,
    added_line_leaks,
    check_python_utf8_in_diff,
    configured_identity,
    forbidden_paths,
    identity_mismatch,
    load_terms,
    load_wrong_names,
    oversized_paths,
)
from core.guard_rules import check_handoff_consistency
from core.shell_parse import git_run


def ci_node_majors(repo_root: str) -> list[int]:
    """Read pinned Node major versions from .nvmrc, .node-version, and .github/workflows/*."""
    root = Path(repo_root)
    majors: set[int] = set()
    for fname in (".nvmrc", ".node-version"):
        p = root / fname
        if p.is_file():
            try:
                m = re.match(r"^v?(\d+)", p.read_text(encoding="utf-8", errors="replace").strip())
                if m:
                    majors.add(int(m.group(1)))
            except OSError:
                pass
    wf_dir = root / ".github" / "workflows"
    if wf_dir.is_dir():
        for wf in sorted(wf_dir.iterdir()):
            if not wf.is_file():
                continue
            try:
                text = wf.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            for m in re.finditer(r"node-version\s*:\s*\[?\s*['\"]?v?(\d+)", text):
                majors.add(int(m.group(1)))
            for m in re.finditer(r"node-version\s*:\s*\[([^\]]*)\]", text):
                for n in re.finditer(r"(\d+)", m.group(1)):
                    majors.add(int(n.group(1)))
    return sorted(majors)


def check_lockfile_metadata(lockfile_text: str, ci_majors: list[int]) -> str | None:
    """Validate staged package-lock.json metadata against CI Node majors.

    Fixes PR #6 deadlock: inspects the lockfile itself (lockfileVersion & engines.node),
    NEVER the host machine's `node` binary version, so regenerating under `npx -p node@20`
    on a Node 24 workstation passes cleanly.
    """
    if not ci_majors or not lockfile_text.strip():
        return None
    try:
        data = json.loads(lockfile_text)
    except ValueError:
        return "[E24:lockfile] Staged package-lock.json is not valid JSON. Fix: regenerate it cleanly with npm."
    if not isinstance(data, dict):
        return None
    lv = data.get("lockfileVersion")
    min_ci = min(ci_majors)
    # npm 9+ (Node 18+) writes lockfileVersion 3; Node <=16 (npm 7-8) only reads lockfileVersion <=2.
    if isinstance(lv, int) and lv >= 3 and min_ci < 18:
        return (
            f"[E24:lockfile] package-lock.json has lockfileVersion {lv}, but CI pins Node {min_ci} (<18). "
            f"Fix: regenerate with `--lockfile-version=2` or under Node {min_ci}."
        )
    root_pkg = (data.get("packages") or {}).get("") if isinstance(data.get("packages"), dict) else None
    engines_node = root_pkg.get("engines", {}).get("node") if isinstance(root_pkg, dict) and isinstance(root_pkg.get("engines"), dict) else None
    if isinstance(engines_node, str):
        m = re.match(r"^>=\s*(\d+)", engines_node.strip())
        if m and int(m.group(1)) > max(ci_majors):
            return (
                f"[E24:lockfile] package-lock.json root engines.node (`{engines_node}`) exceeds CI Node {ci_majors}. "
                "Fix: align engines.node and CI node-version."
            )
    return None


def run_pre_commit(repo_root: str | None = None, env: Mapping[str, str] | None = None) -> list[str]:
    """Run all pre-commit checks and return a list of E11 failure messages (empty = pass)."""
    top = repo_root or git_run(os.getcwd(), "rev-parse", "--show-toplevel") or os.getcwd()
    fails: list[str] = []

    raw_staged = git_run(top, "diff", "--cached", "--name-only", "--diff-filter=ACMR") or ""
    staged = [p.strip() for p in raw_staged.splitlines() if p.strip()]

    # 1. Forbidden paths (allows .agents/rules|skills|hooks/; blocks .env.development, .qa, .work, etc.).
    bad = forbidden_paths(staged)
    if bad:
        fails.append(
            f"[E2:forbidden-paths] Staged files that never belong in git: {', '.join(bad)}. "
            "Fix: unstage with `git reset HEAD <file>` and add to `.gitignore`."
        )

    # 2. Oversized files (> 5 MB).
    for rel, sz in oversized_paths(staged, top):
        mb = sz / (1024 * 1024)
        fails.append(
            f"[E9:file-size] Staged file `{rel}` is {mb:.1f} MB (cap 5.0 MB). "
            "Fix: remove generated bulk or store large binaries outside git."
        )

    # 3. Configurable commit identity (handles unset git user.name gracefully).
    want = configured_identity(top, env=env)
    if want:
        author = git_run(top, "var", "GIT_AUTHOR_IDENT")
        committer = git_run(top, "var", "GIT_COMMITTER_IDENT")
        mismatch = identity_mismatch(author, want) or identity_mismatch(committer, want)
        if mismatch:
            fails.append(
                f"[E2:commit-identity] {mismatch}. "
                f"Fix: configure `git config user.name` and `user.email` to match `{want}`."
            )

    # 4. Fixed package-lock.json metadata check (no host-Node deadlock).
    lockfiles = [p for p in staged if p == "package-lock.json" or p.endswith("/package-lock.json")]
    if lockfiles:
        majors = ci_node_majors(top)
        for lf in lockfiles:
            blob = git_run(top, "show", f":{lf}")
            if blob is None:
                p = Path(top) / lf
                blob = p.read_text(encoding="utf-8", errors="replace") if p.is_file() else ""
            err = check_lockfile_metadata(blob, majors)
            if err:
                fails.append(err)

    # 5. Staged diff leak scan + Python UTF-8 check.
    diff = git_run(top, "diff", "--cached", "--unified=0", "--no-color", "--no-ext-diff") or ""
    custom_terms = load_terms(top, env=env) + load_wrong_names(top)
    leaks = added_line_leaks(diff, DEFAULT_CODE_LEAK_PATTERNS, custom_terms=custom_terms)
    for lk in leaks[:5]:
        fails.append(
            f"[E2:diff-leak] {lk['name']} in `{lk['file']}` (`{lk['match'][:60]}`). "
            "Fix: remove the private/secret value before committing."
        )

    for py_hit in check_python_utf8_in_diff(diff, repo_root=top)[:5]:
        fails.append(
            f"[E19:python-utf8] `{py_hit['file']}` adds `{py_hit['snippet']}` without explicit `encoding=\"utf-8\"`. "
            "Fix: pass `encoding=\"utf-8\"` so Windows cp1252 defaults cannot corrupt I/O."
        )

    # 6. Handoff consistency (safe on `git rm HANDOFF.md`).
    handoff_v = check_handoff_consistency(top)
    if not handoff_v.is_allow:
        fails.append(handoff_v.format_message())

    # 7. E27: a staged AGENTS.md/CLAUDE.md/GEMINI.md must not add fail-level rot (older rot never blocks).
    if any(p.rsplit("/", 1)[-1].lower() in RULES_BASENAMES for p in staged):
        new_md, _ = lint_and_split(top, staged=True)
        for f in new_md:
            if f.fail:
                fails.append(f"[{f.rule}] {f.path}:{f.line} {f.message}")

    return fails


def main() -> int:
    fails = run_pre_commit()
    if fails:
        sys.stderr.write("pawstack pre-commit blocked this commit:\n")
        for f in fails:
            sys.stderr.write(f"- {f}\n")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
