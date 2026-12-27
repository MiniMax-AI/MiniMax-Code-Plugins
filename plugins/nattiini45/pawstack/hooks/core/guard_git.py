"""E9/E13/E14/E15/E16 tokenized git and forge (`gh`) command guards."""

from __future__ import annotations

from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
from typing import Any, Callable

from .shell_parse import (
    default_branch as _default_branch,
    detect_shell,
    flag_value,
    gh_args,
    git_args,
    git_run,
    has_flag,
    host_path,
    is_powershell,
    positionals,
    run_cmd,
    segments,
    strip_quoted_and_heredocs,
)
from .types import Verdict, allow, ask, deny, strongest

SHARED_BRANCHES = re.compile(r"^(main|master)$")
CONVENTIONAL_TITLE = re.compile(
    r"^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9 ./_-]+\))?!?: \S.*"
)
_PUSH_VALUED = ("-o", "--push-option", "--repo", "--receive-pack", "--exec")
_LICENCE_FLAGS = re.compile(
    r"--accept-(?:package|source)-agreements|--accept-licen[cs]e|ACCEPT_EULA=Y|--agree-tos\b",
    re.IGNORECASE,
)
_BYPASS_ENV = re.compile(r"\bPAWSTACK_(?:SKIP_CI_LOCAL|ALLOW_DEFAULT_PUSH)\s*=")
_TAG_REF = re.compile(r"^(?:refs/tags/|v?\d+\.\d+(?:\.\d+)?)")


@dataclass
class GitContext:
    cwd: str
    platform: str = "win32" if os.name == "nt" else "posix"
    is_subagent: bool = False
    current_branch: Callable[[], str | None] | None = None
    default_branch: Callable[[], str | None] | None = None
    allow_default_push: Callable[[], bool] | None = None
    has_upstream_remote: Callable[[], bool] | None = None
    upstream_slug: Callable[[], str | None] | None = None
    worktree_count: Callable[[], int] | None = None
    pr_for_branch: Callable[[str], dict[str, Any] | None] | None = None
    repo_checks_title: Callable[[], bool] | None = None
    worktree_place: Callable[[str], str | None] | None = None
    dirty_files: Callable[[], list[str]] | None = None


def make_live_git_context(cwd: str, is_subagent: bool = False, platform: str | None = None) -> GitContext:
    plat = platform or ("win32" if os.name == "nt" else "posix")
    top_cache: list[str] = []
    branch_cache: list[str | None] = []

    def _top() -> str:
        if not top_cache:
            top_cache.append(git_run(cwd, "rev-parse", "--show-toplevel") or cwd)
        return top_cache[0]

    def cur_branch() -> str | None:
        if not branch_cache:
            branch_cache.append(git_run(cwd, "branch", "--show-current") or None)
        return branch_cache[0]

    def allow_def() -> bool:
        return (Path(_top()) / ".pawstack" / "allow-default-push").is_file()

    def has_upstream() -> bool:
        remotes = (git_run(_top(), "remote") or "").splitlines()
        return "upstream" in {r.strip() for r in remotes}

    def upstream_slug() -> str | None:
        url = git_run(_top(), "remote", "get-url", "upstream") or ""
        m = re.search(r"[:/]([^/:]+/[^/.]+?)(?:\.git)?$", url.strip())
        return m.group(1) if m else None

    def wt_count() -> int:
        out = git_run(_top(), "worktree", "list", "--porcelain") or ""
        return sum(1 for line in out.splitlines() if line.startswith("worktree "))

    def pr_for(branch: str) -> dict[str, Any] | None:
        raw = run_cmd(["gh", "pr", "view", branch, "--json", "number,state,statusCheckRollup"], cwd=_top(), timeout=10.0)
        if not raw:
            return None
        try:
            pr = json.loads(raw)
            rollup = pr.get("statusCheckRollup") or []
            pending = sum(
                1
                for c in rollup
                if isinstance(c, dict)
                and ((c.get("status") and c["status"] != "COMPLETED") or c.get("state") == "PENDING")
            )
            return {"number": pr.get("number"), "state": pr.get("state"), "pending": pending}
        except ValueError:
            return None

    def checks_title() -> bool:
        top = _top()
        names = (git_run(top, "ls-files", ".github/workflows") or "").splitlines()
        for name in names:
            if re.search(r"title", name, re.IGNORECASE):
                return True
            try:
                body = (Path(top) / name).read_text(encoding="utf-8", errors="replace")
            except OSError:
                body = ""
            if re.search(r"semantic-pull-request|pr-title", body, re.IGNORECASE):
                return True
        return False

    def wt_place(path_arg: str) -> str | None:
        abs_p = os.path.abspath(os.path.join(cwd, host_path(path_arg, platform=plat)))
        drive_root = Path(abs_p).anchor
        rel_parts = [p for p in Path(os.path.relpath(abs_p, drive_root)).parts if p not in (".", "")]
        if len(rel_parts) <= 1:
            return f"Worktree at a drive or filesystem root ({abs_p})."
        top = _top()
        cfg_file = Path(top) / ".pawstack" / "worktree-root"
        if cfg_file.is_file():
            try:
                fixed = cfg_file.read_text(encoding="utf-8").strip()
            except OSError:
                fixed = ""
            if fixed:
                want = os.path.abspath(os.path.join(top, fixed))
                try:
                    if os.path.commonpath([os.path.normcase(want), os.path.normcase(abs_p)]) != os.path.normcase(want):
                        return f"This repo keeps worktrees under `{fixed}`."
                except ValueError:
                    return f"This repo keeps worktrees under `{fixed}`."
        return None

    def dirty() -> list[str]:
        out = git_run(_top(), "status", "--porcelain") or ""
        return [line[3:].strip() for line in out.splitlines() if len(line) > 3][:30]

    return GitContext(
        cwd=cwd,
        platform=plat,
        is_subagent=is_subagent,
        current_branch=cur_branch,
        default_branch=lambda: _default_branch(_top()),
        allow_default_push=allow_def,
        has_upstream_remote=has_upstream,
        upstream_slug=upstream_slug,
        worktree_count=wt_count,
        pr_for_branch=pr_for,
        repo_checks_title=checks_title,
        worktree_place=wt_place,
        dirty_files=dirty,
    )


def check_git_command(
    command: str,
    ctx: GitContext,
    tool_name: str = "Bash",
    host: str = "generic",
    env: dict[str, str] | None = None,
) -> Verdict:
    """Run all tokenized git, gh, worktree, publish, and licence checks."""
    if not command or not command.strip():
        return allow()

    shell = detect_shell(tool_name, host=host, platform=ctx.platform, env=env)
    ps = is_powershell(shell)
    code = strip_quoted_and_heredocs(command, ps=ps)
    hits: list[Verdict] = []

    if _BYPASS_ENV.search(code):
        hits.append(
            deny(
                "E14:no-bypass",
                "PAWSTACK_SKIP_CI_LOCAL and PAWSTACK_ALLOW_DEFAULT_PUSH are reserved for the owner's shell.",
                "Remove the override variable and satisfy the hook or ask the owner.",
            )
        )

    if _LICENCE_FLAGS.search(code):
        hits.append(
            deny(
                "E16:licence-accept",
                "Command automatically accepts a licence or terms on the owner's behalf.",
                "Remove the auto-accept flag and ask the owner to accept the licence/terms.",
            )
        )

    for seg in segments(command, ps=ps):
        bin_name = re.sub(r"\.exe$", "", os.path.basename(seg[0]), flags=re.IGNORECASE).lower()
        rest = seg[1:]

        # Worktree node_modules junction/symlink ban (E9).
        joined_seg = " ".join(seg)
        if re.search(r"node_modules", joined_seg, re.IGNORECASE) and (
            bin_name == "mklink"
            or (bin_name == "cmd" and re.search(r"\bmklink\b", joined_seg, re.IGNORECASE))
            or (bin_name == "new-item" and re.search(r"Junction|SymbolicLink", joined_seg, re.IGNORECASE))
        ):
            hits.append(
                deny(
                    "E9:worktree-node-modules-link",
                    "Linking/junctioning `node_modules` into a worktree risks emptying the main checkout on install/removal.",
                    "Install dependencies independently inside the worktree.",
                )
            )

        # Public package publish (E16).
        if bin_name in ("npm", "pnpm", "yarn") and rest and rest[0] == "publish" and not has_flag(rest, ["--dry-run"]):
            hits.append(
                ask(
                    "E16:public-publish",
                    f"`{bin_name} publish` publishes a package publicly.",
                    "Run with `--dry-run` first and confirm explicit owner approval for this package and version.",
                )
            )

        # ---------- git ----------
        if bin_name == "git":
            g = git_args(rest)
            sub = g[0] if g else ""
            sub_args = g[1:] if len(g) > 1 else []

            # E14: hook/signing bypasses.
            if (
                has_flag(seg, ["--no-verify"])
                or (sub == "commit" and has_flag(sub_args, ["-n"]))
                or any(re.match(r"^core\.hooksPath=", t, re.IGNORECASE) for t in seg)
            ):
                hits.append(
                    deny(
                        "E14:no-bypass",
                        "Skipping repository hooks (`--no-verify`, `commit -n`, `core.hooksPath=`) is blocked.",
                        "Fix the issue reported by the hook rather than bypassing it.",
                    )
                )
            if has_flag(seg, ["--no-gpg-sign"]) or any(
                re.match(r"^commit\.gpgsign=false$", t, re.IGNORECASE) for t in seg
            ):
                hits.append(
                    deny(
                        "E14:no-bypass",
                        "Disabling commit signing from an agent shell is blocked.",
                        "Remove `--no-gpg-sign` / `commit.gpgsign=false`.",
                    )
                )

            # E13: stage-by-name (`git add -A/--all/-u/--update/.` and `git commit -a/-am`).
            if sub == "add":
                add_flags = [t for t in sub_args if t.startswith("-")]
                add_pos = positionals(sub_args)
                bulk_flag = has_flag(add_flags, ["-A", "--all", "-u", "--update"]) or any(
                    t.startswith("-") and not t.startswith("--") and ("A" in t or "u" in t) for t in add_flags
                )
                bulk_path = any(p in (".", "./", ".\\", "*", ":/") for p in add_pos)
                if bulk_flag or bulk_path:
                    dirty_list = ctx.dirty_files() if ctx.dirty_files else []
                    sample = f" Dirty files: {', '.join(dirty_list[:8])}." if dirty_list else ""
                    hits.append(
                        deny(
                            "E13:stage-by-name",
                            f"Bulk staging (`git add {' '.join(sub_args[:3])}`) stages unintended/unrelated files.{sample}",
                            "Stage explicit file paths by name: `git add path/to/file1 path/to/file2`.",
                        )
                    )

            if sub == "commit":
                if any(
                    t in ("-a", "--all") or (t.startswith("-") and not t.startswith("--") and "a" in t[1:])
                    for t in sub_args
                ):
                    hits.append(
                        deny(
                            "E13:stage-by-name",
                            "`git commit -a`/`-am` stages all tracked edits without explicit file selection.",
                            "Stage files by name (`git add <files>`) and run `git commit` without `-a`.",
                        )
                    )
                # E15: empty commits burn paid CI.
                if has_flag(sub_args, ["--allow-empty"]):
                    hits.append(
                        deny(
                            "E15:ci-spend",
                            "Empty commits (`--allow-empty`) re-trigger every paid CI workflow.",
                            "Tell the owner the reviewer/check did not run so they can re-trigger only that job.",
                        )
                    )

            # E13: multi-worktree git stash ban.
            if sub == "stash":
                stash_action = sub_args[0] if sub_args and not sub_args[0].startswith("-") else "push"
                if stash_action not in ("list", "show"):
                    wt_n = ctx.worktree_count() if ctx.worktree_count else 1
                    if wt_n > 1 or ctx.is_subagent:
                        hits.append(
                            deny(
                                "E13:multi-worktree-stash",
                                f"`git stash` is shared across all {wt_n} worktrees; another agent can pop or overwrite it.",
                                "Commit WIP to a dedicated branch instead of stashing.",
                            )
                        )

            # E9: worktree placement.
            if sub == "worktree" and sub_args and sub_args[0] == "add":
                wt_pos = positionals(sub_args[1:], ["-b", "-B", "--reason"])
                if wt_pos and ctx.worktree_place:
                    problem = ctx.worktree_place(wt_pos[0])
                    if problem:
                        hits.append(
                            deny(
                                "E9:worktree-place",
                                problem,
                                "Place the worktree inside the repository's configured worktree folder (e.g. `.worktrees/<name>`).",
                            )
                        )

            # E14/E15/E16: git push checks.
            if sub == "push":
                # Force-push (allow --force-with-lease).
                if has_flag(sub_args, ["--force", "-f"]) or any(
                    t.startswith("+") and not t.startswith("++") for t in positionals(sub_args, _PUSH_VALUED)[1:]
                ):
                    if not has_flag(sub_args, ["--force-with-lease"]):
                        hits.append(
                            deny(
                                "E14:no-bypass",
                                "Force-push (`-f`/`--force`/`+ref`) can overwrite remote history.",
                                "Use `--force-with-lease` on your own feature branch, never on a shared branch.",
                            )
                        )

                if not has_flag(sub_args, ["--delete", "-d", "--dry-run", "-n"]):
                    pos = positionals(sub_args, _PUSH_VALUED)
                    remote = pos[0] if pos else ""
                    refspecs = pos[1:] if len(pos) > 1 else []

                    # E14: fork-pr-target (fixes PR #5 bypass on `git push -u upstream main`).
                    if remote == "upstream" and (ctx.has_upstream_remote() if ctx.has_upstream_remote else False):
                        hits.append(
                            deny(
                                "E14:fork-pr-target",
                                "Refusing to push directly to the `upstream` remote in a fork repository.",
                                "Push to `origin` (your fork) instead: `git push -u origin <branch>`.",
                            )
                        )

                    # E16: public tag push ask.
                    pushing_tags = has_flag(sub_args, ["--tags"]) or any(
                        _TAG_REF.match(r.lstrip("+").split(":")[-1]) for r in refspecs if not r.startswith(":")
                    )
                    if pushing_tags:
                        hits.append(
                            ask(
                                "E16:public-tag-push",
                                "Pushing git tags publishes release triggers publicly.",
                                "Confirm explicit owner approval for this exact tag and commit SHA.",
                            )
                        )

                    branch = ctx.current_branch() if ctx.current_branch else None
                    dsts: list[str] = []
                    if refspecs:
                        for r in refspecs:
                            s = r.lstrip("+")
                            if s.startswith(":"):
                                continue
                            d = s.split(":")[-1] if ":" in s else s
                            if d in ("HEAD", "@"):
                                d = branch or ""
                            if d and not d.startswith("refs/tags/") and not _TAG_REF.match(d):
                                dsts.append(d.removeprefix("refs/heads/"))
                    elif not has_flag(sub_args, ["--tags"]) and branch:
                        dsts.append(branch)

                    def_branch = ctx.default_branch() if ctx.default_branch else "main"

                    def _is_shared(b: str) -> bool:
                        return bool(b) and (bool(SHARED_BRANCHES.match(b)) or (bool(def_branch) and b == def_branch))

                    if has_flag(sub_args, ["--all", "--mirror", "--branches"]) or any(_is_shared(d) for d in dsts):
                        if not (ctx.allow_default_push() if ctx.allow_default_push else False):
                            hits.append(
                                ask(
                                    "E14:no-push-default",
                                    f"Direct push to default/shared branch (`{', '.join(dsts) or 'default'}`).",
                                    "Push to a feature branch and open a PR, or add `.pawstack/allow-default-push` if this repo intentionally commits to main.",
                                )
                            )
                    else:
                        for dst in dict.fromkeys(dsts):
                            pr = ctx.pr_for_branch(dst) if ctx.pr_for_branch else None
                            if not pr:
                                continue
                            state = str(pr.get("state") or "").upper()
                            if state and state != "OPEN":
                                hits.append(
                                    deny(
                                        "E14:merged-pr",
                                        f"PR #{pr.get('number')} for `{dst}` is already {state.lower()}.",
                                        "Fetch and cut a fresh branch from `origin`'s default branch for follow-up work.",
                                    )
                                )
                            elif int(pr.get("pending") or 0) > 0:
                                hits.append(
                                    ask(
                                        "E15:one-push-per-round",
                                        f"{pr['pending']} check(s) are still pending on PR #{pr.get('number')}.",
                                        "Wait for the review/CI round to finish and batch fixes into one push.",
                                    )
                                )

        # ---------- gh ----------
        if bin_name == "gh":
            h = gh_args(rest)
            h0 = h[0] if len(h) > 0 else ""
            h1 = h[1] if len(h) > 1 else ""

            if h0 == "pr" and h1 == "merge" and not has_flag(h, ["--disable-auto"]):
                if has_flag(h, ["--admin"]):
                    hits.append(
                        deny(
                            "E14:no-bypass",
                            "`gh pr merge --admin` bypasses branch protection.",
                            "Wait for required checks or escalate to the owner.",
                        )
                    )
                elif not has_flag(h, ["--match-head-commit"]):
                    hits.append(
                        deny(
                            "E14:merge-pin",
                            "`gh pr merge` is not pinned to the verified head SHA.",
                            "Pass `--match-head-commit <full-sha>` for the exact commit you verified.",
                        )
                    )
                if has_flag(h, ["--auto"]):
                    hits.append(
                        ask(
                            "E14:merge-go",
                            "Arming `--auto` merge merges as soon as checks go green.",
                            "Confirm the owner's explicit go for merging this PR.",
                        )
                    )

            if h0 == "pr" and h1 in ("create", "edit"):
                # E14: fork-pr-target on gh pr create.
                if h1 == "create" and (ctx.has_upstream_remote() if ctx.has_upstream_remote else False):
                    target_repo = flag_value(rest, ["-R", "--repo"])
                    up_slug = ctx.upstream_slug() if ctx.upstream_slug else None
                    if not target_repo or (up_slug and target_repo.lower() == up_slug.lower()):
                        hits.append(
                            deny(
                                "E14:fork-pr-target",
                                "This repo has an `upstream` remote; `gh pr create` without `--repo <fork>` risks opening an upstream PR.",
                                "Pass `--repo <owner/fork>` explicitly so the PR targets your fork.",
                            )
                        )
                # E14: Conventional Commits PR title check.
                if ctx.repo_checks_title and ctx.repo_checks_title():
                    title = flag_value(h, ["--title", "-t"])
                    if title is not None and not CONVENTIONAL_TITLE.match(title):
                        hits.append(
                            deny(
                                "E14:pr-title",
                                f"PR title `{title}` does not match Conventional Commits (`type(scope): summary`).",
                                "Rewrite `--title` as `feat(...): ...` or `fix(...): ...`.",
                            )
                        )

            if h0 == "release" and h1 == "create":
                hits.append(
                    ask(
                        "E16:public-release",
                        "`gh release create` publishes a release.",
                        "Confirm explicit owner approval and verify dry-run/digest first.",
                    )
                )

            if h0 == "workflow" and h1 == "run" and re.search(r"\b(release|publish)\b", " ".join(h[2:]), re.IGNORECASE):
                hits.append(
                    ask(
                        "E16:public-workflow",
                        "Triggering a release/publish workflow makes artifacts public.",
                        "Confirm explicit owner approval for this release workflow run.",
                    )
                )

    return strongest(hits)
