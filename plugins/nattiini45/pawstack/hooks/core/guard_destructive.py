"""E9/E12 two-tier destructive command guard (/careful + 3-class deletion)."""

from __future__ import annotations

import os
from pathlib import Path
import re

from .shell_parse import detect_shell, git_args, has_flag, is_powershell, positionals, segments, strip_quoted_and_heredocs
from .types import Decision, Verdict, allow, ask, deny, strongest, warn

# Auto-allowed rebuildable scratch/build artifact basenames (ZCode Z-A04 + gstack /careful).
SCRATCH_ALLOWLIST = frozenset(
    {
        "node_modules",
        "dist",
        "build",
        "out",
        ".next",
        ".nuxt",
        ".turbo",
        ".cache",
        ".parcel-cache",
        ".vite",
        "__pycache__",
        ".pytest_cache",
        ".mypy_cache",
        ".ruff_cache",
        ".work",
        ".qa",
        "coverage",
        "target",
        "tmp",
        "scratch",
    }
)

_HIGH_RM_TARGETS = re.compile(
    r"^(?:/+|~(?:/.*)?|\$HOME(?:/.*)?|\$\{HOME\}(?:/.*)?|\.\.(?:/.*)?|/\*|[A-Za-z]:[/\\]*|[A-Za-z]:[/\\]+(?:Windows|Program Files|Users)(?:[/\\]*)?)$",
    re.IGNORECASE,
)
_GATEWAY_PROC = re.compile(r"\b(hermes|gateway|daemon|supervisor|sshd|systemd)\b", re.IGNORECASE)
_DDL_CLI = re.compile(r"\bDROP\s+(?:DATABASE|SCHEMA|TABLE)\b|\bTRUNCATE\s+TABLE\b", re.IGNORECASE)


def _is_scratch_target(target: str) -> bool:
    t = target.strip().strip("\"'").replace("\\", "/").rstrip("/")
    if not t or "*" in t or "?" in t or "$(" in t or "`" in t:
        return False
    parts = [p for p in t.split("/") if p and p != "."]
    if not parts or ".." in parts:
        return False
    # Never auto-allow filesystem root or parent traversal.
    if t.startswith("/") and not any(p in SCRATCH_ALLOWLIST for p in parts):
        return False
    return parts[-1].lower() in SCRATCH_ALLOWLIST or any(
        p.lower() in (".work", ".qa", "scratch", "pawstack-hooks") for p in parts
    )


def _has_explicit_manifest(cmd: str, cwd: str | None = None, env: dict[str, str] | None = None) -> bool:
    env_map = env if env is not None else os.environ
    env_m = (env_map.get("PAWSTACK_DELETION_MANIFEST") or "").strip()
    if env_m and Path(env_m).is_file():
        return True
    # Only count an explicit manifest reference flag or stdin file, NOT a wildcard like `*manifest*`.
    if re.search(r"(?:--manifest(?:=|\s+)\S+|--files-from(?:=|\s+)\S+|<\s*\S*deletion-manifest\S*)", cmd):
        return True
    if cwd and (Path(cwd) / ".pawstack" / "deletion-manifest.md").is_file():
        return True
    return False


def _degrade_if_headless(v: Verdict, headless: bool) -> Verdict:
    if headless and v.decision == Decision.ASK:
        return warn(
            v.rule_id,
            f"(headless advisory — would ask owner) {v.reason}",
            v.fix,
        )
    return v


def check_destructive(
    command: str,
    tool_name: str = "Bash",
    host: str = "generic",
    platform: str | None = None,
    cwd: str | None = None,
    headless: bool = False,
    env: dict[str, str] | None = None,
) -> Verdict:
    """Evaluate a shell command under the two-tier /careful destructive guard."""
    if not command or not command.strip():
        return allow()
    shell = detect_shell(tool_name, host=host, platform=platform, env=env)
    ps = is_powershell(shell)
    code = strip_quoted_and_heredocs(command, ps=ps)
    hits: list[Verdict] = []

    # Pipeline bulk deletes (xargs rm, find -delete/-exec rm, Get-ChildItem | Remove-Item).
    bulk_pipe = (
        re.search(r"\bfind\b[^\n]*(-delete|-exec\s+rm\b)", code)
        or re.search(r"\bxargs\b[^\n]*\brm\b", code)
        or re.search(r"\bGet-ChildItem\b[^\n]*\|[^\n]*\bRemove-Item\b", code, re.IGNORECASE)
    )
    if bulk_pipe and not _has_explicit_manifest(command, cwd=cwd, env=env):
        hits.append(
            _degrade_if_headless(
                ask(
                    "E9:bulk-delete-manifest",
                    "Bulk recursive delete pipeline without an explicit deletion manifest.",
                    "Write the exact path list to a deletion manifest (templates/deletion-manifest.md), verify no active process holds them, and delete only listed entries.",
                ),
                headless,
            )
        )

    for seg in segments(command, ps=ps):
        bin_raw = seg[0]
        bin_name = re.sub(r"\.exe$", "", os.path.basename(bin_raw), flags=re.IGNORECASE).lower()
        rest = seg[1:]

        # HIGH: disk format / raw device overwrite.
        if bin_name in ("mkfs", "format", "diskpart") or bin_name.startswith("mkfs."):
            hits.append(
                deny(
                    "E12:destructive-disk",
                    f"Destructive disk/filesystem command `{bin_raw}`.",
                    "Never format or repartition disks from an agent shell; ask the owner.",
                )
            )
            continue
        if bin_name == "dd" and any(re.match(r"^of=/dev/", t) for t in rest):
            hits.append(
                deny(
                    "E12:destructive-dd",
                    "Raw device overwrite via `dd of=/dev/...`.",
                    "Target a regular file inside the workspace/scratch instead of a block device.",
                )
            )
            continue

        # HIGH: destructive git commands (git reset --hard, git clean -f).
        if bin_name == "git":
            g = git_args(rest)
            if g and g[0] == "reset" and has_flag(g[1:], ["--hard"]):
                hits.append(
                    deny(
                        "E12:git-reset-hard",
                        "`git reset --hard` permanently discards uncommitted working-tree edits.",
                        "Park edits on a WIP branch or inspect `git diff` first; ask the owner before hard resets.",
                    )
                )
            if g and g[0] == "clean" and any(re.match(r"^-[a-zA-Z]*f", t) or t == "--force" for t in g[1:]):
                targets = positionals(g[1:], ["-e", "--exclude"])
                if not targets or not all(_is_scratch_target(t) for t in targets):
                    hits.append(
                        deny(
                            "E12:git-clean-force",
                            "`git clean -f` permanently deletes untracked files.",
                            "Run `git clean -n` to preview and delete only named scratch files.",
                        )
                    )

        # HIGH: raw PID / tree kill targeting daemon/gateway (PR #3 F6).
        if bin_name == "taskkill" and has_flag(rest, ["/T", "/t"]) and _GATEWAY_PROC.search(command):
            hits.append(
                deny(
                    "E12:gateway-tree-kill",
                    "`taskkill /T` tree-kill targeting a gateway/daemon risks self-killing active sessions.",
                    "Use the service's documented graceful stop/restart command after verifying PID ownership.",
                )
            )

        # HIGH/MEDIUM: POSIX rm -r / -rf.
        if bin_name == "rm":
            recursive = any(
                t in ("-r", "-R", "--recursive") or (t.startswith("-") and not t.startswith("--") and ("r" in t.lower()))
                for t in rest
            )
            if recursive:
                targets = positionals(rest)
                for t in targets:
                    if _HIGH_RM_TARGETS.match(t):
                        hits.append(
                            deny(
                                "E12:destructive-rm-root",
                                f"Catastrophic recursive delete target `{t}`.",
                                "Delete only specific project subdirectories verified by exact path.",
                            )
                        )
                        break
                else:
                    if targets and all(_is_scratch_target(t) for t in targets):
                        continue
                    has_glob = any(any(ch in t for ch in ("*", "?", "$", "`")) for t in targets)
                    if has_glob and not _has_explicit_manifest(command, cwd=cwd, env=env):
                        hits.append(
                            _degrade_if_headless(
                                ask(
                                    "E9:bulk-delete-manifest",
                                    f"Glob/bulk recursive delete `rm -r {' '.join(targets[:3])}` without a deletion manifest.",
                                    "Write the concrete target list to a deletion manifest first and delete only listed paths.",
                                ),
                                headless,
                            )
                        )
                    elif targets:
                        hits.append(
                            _degrade_if_headless(
                                ask(
                                    "E12:destructive-rm",
                                    f"Recursive delete outside scratch allowlist: `{', '.join(targets[:3])}`.",
                                    "Confirm with the owner or restrict deletion to rebuildable scratch/build folders.",
                                ),
                                headless,
                            )
                        )

        # HIGH/MEDIUM: PowerShell Remove-Item -Recurse.
        if bin_name in ("remove-item", "ri", "rd", "rmdir"):
            recursive = has_flag(rest, ["-Recurse", "-recurse", "/s", "/S"])
            if recursive:
                targets = positionals(rest, ["-Include", "-Exclude", "-Filter"])
                if any(_HIGH_RM_TARGETS.match(t) for t in targets):
                    hits.append(
                        deny(
                            "E12:destructive-rm-root",
                            f"Catastrophic recursive PowerShell delete target in `{bin_raw}`.",
                            "Never recursively delete drive roots or home directories; target exact project paths.",
                        )
                    )
                elif targets and all(_is_scratch_target(t) for t in targets):
                    continue
                elif any("*" in t or "?" in t for t in targets) and not _has_explicit_manifest(command, cwd=cwd, env=env):
                    hits.append(
                        _degrade_if_headless(
                            ask(
                                "E9:bulk-delete-manifest",
                                "Wildcard recursive `Remove-Item -Recurse` without a deletion manifest.",
                                "Write a deletion manifest first and remove each explicit `-LiteralPath`.",
                            ),
                            headless,
                        )
                    )
                elif targets:
                    hits.append(
                        _degrade_if_headless(
                            ask(
                                "E12:destructive-rm",
                                f"Recursive delete outside scratch allowlist: `{', '.join(targets[:3])}`.",
                                "Confirm with the owner or use `-LiteralPath` on rebuildable scratch folders.",
                            ),
                            headless,
                        )
                    )

        # MEDIUM/HIGH: destructive CLI database / cluster commands.
        if bin_name in ("psql", "mysql", "sqlite3") and _DDL_CLI.search(" ".join(rest)):
            hits.append(
                _degrade_if_headless(
                    ask(
                        "E12:destructive-ddl",
                        f"Destructive SQL DDL/TRUNCATE via `{bin_name}`.",
                        "Write schema changes as a repo migration file and get the owner's go.",
                    ),
                    headless,
                )
            )
        if bin_name == "kubectl" and len(rest) >= 2 and rest[0] == "delete" and rest[1] in ("namespace", "ns", "deployment", "deploy", "statefulset", "sts"):
            hits.append(
                _degrade_if_headless(
                    ask(
                        "E12:destructive-kubectl",
                        f"`kubectl delete {rest[1]}` removes live cluster resources.",
                        "Verify context and get explicit owner approval before deleting live resources.",
                    ),
                    headless,
                )
            )

    return strongest(hits)
