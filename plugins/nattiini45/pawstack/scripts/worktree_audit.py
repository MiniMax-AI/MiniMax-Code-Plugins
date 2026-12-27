#!/usr/bin/env python3
"""Read-only git worktree, Windows NTFS junction, and agent scratch disk auditor (E9).

Zero external dependencies (Python 3.10+ stdlib only).
Cross-platform Python port of pstack worktree-audit.sh (MIT) + scratch/junction checks.
Never deletes anything; buckets are advisory for cleanup confirmation.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import stat
import subprocess
import sys
import time
from pathlib import Path
from typing import Any


def format_bytes(n: int) -> str:
    units = ("B", "KB", "MB", "GB", "TB")
    val = float(n)
    for u in units:
        if val < 1024.0 or u == units[-1]:
            return f"{val:.1f}{u}" if u != "B" else f"{int(val)}B"
        val /= 1024.0
    return f"{n}B"


def is_junction_or_symlink(path: Path) -> bool:
    if path.is_symlink():
        return True
    if hasattr(os.path, "isjunction"):
        try:
            if os.path.isjunction(path):
                return True
        except OSError:
            pass
    try:
        st = os.lstat(path)
        attrs = getattr(st, "st_file_attributes", 0)
        if attrs & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400):
            return True
    except OSError:
        pass
    return False


def dir_stats_and_junctions(root: Path, max_depth: int = 3) -> tuple[int, list[str]]:
    """Measure real disk usage without following symlinks/junctions, and list top-level junctions."""
    total = 0
    junctions: list[str] = []

    def walk(cur: Path, depth: int) -> None:
        nonlocal total
        try:
            with os.scandir(cur) as it:
                for entry in it:
                    p = Path(entry.path)
                    if is_junction_or_symlink(p):
                        if depth <= max_depth:
                            try:
                                junctions.append(p.relative_to(root).as_posix())
                            except ValueError:
                                junctions.append(p.name)
                        continue
                    try:
                        if entry.is_file(follow_symlinks=False):
                            total += entry.stat(follow_symlinks=False).st_size
                        elif entry.is_dir(follow_symlinks=False):
                            walk(p, depth + 1)
                    except OSError:
                        pass
        except OSError:
            pass

    if root.is_dir():
        walk(root, 0)
    return total, junctions


def run_git(repo: Path, args: list[str]) -> tuple[int, str]:
    proc = subprocess.run(
        ["git", "-C", str(repo), *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return proc.returncode, proc.stdout.strip()


def resolve_base_ref(repo: Path, explicit: str | None) -> str | None:
    if explicit:
        rc, _ = run_git(repo, ["rev-parse", "--verify", "--quiet", f"{explicit}^{{commit}}"])
        return explicit if rc == 0 else None
    rc, sym = run_git(repo, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])
    candidates = ([sym] if rc == 0 and sym else []) + ["origin/main", "origin/master", "main", "master"]
    for cand in candidates:
        rc2, _ = run_git(repo, ["rev-parse", "--verify", "--quiet", f"{cand}^{{commit}}"])
        if rc2 == 0:
            return cand
    return None


def audit_worktrees(repo: Path, base_override: str | None) -> tuple[str | None, list[dict[str, Any]]]:
    rc, top = run_git(repo, ["rev-parse", "--show-toplevel"])
    if rc != 0 or not top:
        return None, []
    top_path = Path(top)
    base = resolve_base_ref(top_path, base_override)
    rc, porcelain = run_git(top_path, ["worktree", "list", "--porcelain"])
    if rc != 0:
        return base, []

    worktrees: list[Path] = []
    for line in porcelain.splitlines():
        if line.startswith("worktree "):
            worktrees.append(Path(line[len("worktree ") :].strip()))

    now = int(time.time())
    rows: list[dict[str, Any]] = []
    for wt in worktrees[1:]:  # skip primary checkout
        size_b, junctions = dir_stats_and_junctions(wt)
        _, head = run_git(wt, ["rev-parse", "HEAD"])
        rc_ts, ts_str = run_git(wt, ["log", "-1", "--format=%ct", "HEAD"])
        age_days = max(0, (now - int(ts_str)) // 86400) if rc_ts == 0 and ts_str.isdigit() else -1

        merged = False
        if base and head:
            rc_m, _ = run_git(wt, ["merge-base", "--is-ancestor", head, base])
            merged = rc_m == 0

        _, status_out = run_git(wt, ["status", "--porcelain"])
        if not status_out:
            dirty = "clean"
        else:
            lines = [l for l in status_out.splitlines() if l.strip()]
            tracked = [l for l in lines if not l.startswith("??")]
            dirty = f"wip:{len(tracked)}" if tracked else f"scratch:{len(lines)}"

        rc_br, branch = run_git(wt, ["symbolic-ref", "--quiet", "--short", "HEAD"])
        if rc_br != 0 or not branch:
            remote = "detached"
        else:
            rc_rem, rem_sha = run_git(wt, ["rev-parse", "--verify", "--quiet", f"refs/remotes/origin/{branch}"])
            if rc_rem != 0:
                remote = "no-remote"
            elif rem_sha == head:
                remote = "pushed"
            else:
                _, ahead = run_git(wt, ["rev-list", "--count", f"origin/{branch}..HEAD"])
                remote = f"ahead:{ahead or '?'}"

        if dirty.startswith("wip:"):
            bucket = "hold-wip"
        elif merged:
            bucket = "safe"
        else:
            bucket = "review"

        rows.append({
            "size_bytes": size_b,
            "size": format_bytes(size_b),
            "age_days": age_days,
            "merged": merged,
            "dirty": dirty,
            "remote": remote,
            "junctions": junctions,
            "bucket": bucket,
            "path": wt.as_posix(),
        })

    rows.sort(key=lambda r: r["size_bytes"], reverse=True)
    return base, rows


def audit_scratch_dirs(dirs: list[Path]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for d in dirs:
        if not d.exists():
            rows.append({"path": d.as_posix(), "exists": False, "size_bytes": 0, "size": "0B", "junctions": []})
            continue
        size_b, junctions = dir_stats_and_junctions(d)
        rows.append({
            "path": d.as_posix(),
            "exists": True,
            "size_bytes": size_b,
            "size": format_bytes(size_b),
            "junctions": junctions,
        })
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Read-only git worktree, Windows junction, and agent scratch auditor (E9). Never deletes files."
    )
    parser.add_argument("repo", nargs="?", default=".", help="Repository path to inspect (default: current directory)")
    parser.add_argument("-b", "--base", default=None, help="Base ref for merge-ancestor check (default: auto)")
    parser.add_argument("--scratch-dir", action="append", default=[], help="Extra agent scratch/work dir to audit (repeatable)")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Emit JSON output")
    args = parser.parse_args(argv)

    repo_path = Path(args.repo).resolve()
    usage_target = repo_path if repo_path.exists() else Path.cwd()
    disk = shutil.disk_usage(usage_target)
    base, wt_rows = audit_worktrees(repo_path, args.base)
    scratch_rows = audit_scratch_dirs([Path(p).resolve() for p in args.scratch_dir])

    payload = {
        "repo": repo_path.as_posix(),
        "base": base,
        "disk_free_bytes": disk.free,
        "disk_free": format_bytes(disk.free),
        "worktrees": wt_rows,
        "scratch_dirs": scratch_rows,
    }

    if args.as_json:
        print(json.dumps(payload, indent=2))
        return 0

    print(f"# repo: {payload['repo']}  base: {base or 'n/a'}  disk_free: {payload['disk_free']}")
    if wt_rows:
        print("SIZE\tAGE\tMERGED\tDIRTY\tREMOTE\tJUNCTIONS\tBUCKET\tWORKTREE")
        for r in wt_rows:
            age_s = f"{r['age_days']}d" if r["age_days"] >= 0 else "?"
            j_s = ",".join(r["junctions"]) if r["junctions"] else "-"
            print(
                f"{r['size']}\t{age_s}\t{'YES' if r['merged'] else 'no'}\t"
                f"{r['dirty']}\t{r['remote']}\t{j_s}\t{r['bucket']}\t{r['path']}"
            )
    else:
        print("Worktrees: none (or not a git repository with secondary worktrees)")

    if scratch_rows:
        print("\n# scratch directories")
        print("SIZE\tEXISTS\tJUNCTIONS\tPATH")
        for s in scratch_rows:
            j_s = ",".join(s["junctions"]) if s["junctions"] else "-"
            print(f"{s['size']}\t{'yes' if s['exists'] else 'no'}\t{j_s}\t{s['path']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
