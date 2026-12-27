#!/usr/bin/env python3
"""Direct Python CLI gate bypassing #!/bin/sh (for Capy, ZCode, CI, and Windows sandboxes).

Subcommands:
  pre-commit [--repo <dir>]
  pre-push   [--repo <dir>] [--remote <name>] [--remote-url <url>] [--no-ci-local]
  pre-pr     [--repo <dir>] [--base <ref>] [--gate-diff <path>] [--log <file>]
  receipt    <path-to-run-receipt.json>
  budget     [--repo <dir>] [--home <dir>] [--warn <bytes>] [--cap <bytes>]
  agents-md  [--repo <dir>]
  freeze     set <dir> [--session <id>] [--repo <dir>]
             clear     [--session <id>] [--repo <dir>]
             show      [--session <id>] [--repo <dir>]
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

_HOOKS_ROOT = Path(__file__).resolve().parents[1]
if str(_HOOKS_ROOT) not in sys.path:
    sys.path.insert(0, str(_HOOKS_ROOT))

from core.agents_md import lint_and_split, lint_repo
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
from core.guard_rules import check_handoff_consistency, validate_run_receipt
from core.guard_session import RULE_BUDGET_CAP_BYTES, RULE_BUDGET_WARN_BYTES, scan_rule_budgets
from core.shell_parse import default_branch, git_run
from core.state import clear_freeze_root, get_freeze_root, set_freeze_root
from git.pre_commit import run_pre_commit
from git.pre_push import run_pre_push


def _cmd_pre_commit(args: argparse.Namespace) -> int:
    fails = run_pre_commit(repo_root=args.repo)
    if fails:
        sys.stderr.write("pawstack cli_gate pre-commit FAILED:\n")
        for f in fails:
            sys.stderr.write(f"- {f}\n")
        return 1
    sys.stdout.write("pawstack cli_gate pre-commit: PASS\n")
    return 0


def _cmd_pre_push(args: argparse.Namespace) -> int:
    if args.stdin:
        stdin_text = "" if sys.stdin.isatty() else sys.stdin.read(262144)
    else:
        # Never block on an open non-TTY pipe when invoked directly without --stdin.
        top = args.repo or git_run(os.getcwd(), "rev-parse", "--show-toplevel") or os.getcwd()
        head_sha = (git_run(top, "rev-parse", "HEAD") or "").strip()
        branch = (git_run(top, "branch", "--show-current") or "").strip()
        stdin_text = f"refs/heads/{branch} {head_sha} refs/heads/{branch} {'0' * 40}\n" if (head_sha and branch) else ""
    fails = run_pre_push(
        stdin_text,
        remote_name=args.remote or "",
        remote_url=args.remote_url or "",
        repo_root=args.repo,
        run_ci_local=not args.no_ci_local,
    )
    if fails:
        sys.stderr.write("pawstack cli_gate pre-push FAILED:\n")
        for f in fails:
            sys.stderr.write(f"- {f}\n")
        return 1
    sys.stdout.write("pawstack cli_gate pre-push: PASS\n")
    return 0


def _find_gate_diff(explicit: str | None) -> Path | None:
    if explicit:
        p = Path(explicit)
        return p if p.is_file() else None
    for cand in (
        _HOOKS_ROOT.parent / "scripts" / "gate_diff.py",
        Path.cwd() / "scripts" / "gate_diff.py",
    ):
        if cand.is_file():
            return cand
    return None


def _cmd_pre_pr(args: argparse.Namespace) -> int:
    top = args.repo or git_run(os.getcwd(), "rev-parse", "--show-toplevel") or os.getcwd()
    fails: list[str] = []

    # 1. Determine diff range (base..HEAD or fallback to staged + HEAD).
    base = args.base
    if not base:
        def_b = default_branch(top) or "main"
        if git_run(top, "rev-parse", "--verify", "--quiet", f"origin/{def_b}") is not None:
            base = f"origin/{def_b}"
        elif git_run(top, "rev-parse", "--verify", "--quiet", def_b) is not None:
            base = def_b

    if base:
        changed_raw = git_run(top, "diff", "--name-only", "--diff-filter=ACMR", f"{base}...HEAD") or ""
        diff_text = git_run(top, "diff", "--unified=0", "--no-color", "--no-ext-diff", f"{base}...HEAD") or ""
        authors_raw = git_run(top, "log", "--format=%an <%ae>", f"{base}..HEAD") or ""
    else:
        changed_raw = git_run(top, "diff", "--cached", "--name-only", "--diff-filter=ACMR") or ""
        diff_text = git_run(top, "diff", "--cached", "--unified=0", "--no-color", "--no-ext-diff") or ""
        authors_raw = git_run(top, "log", "-1", "--format=%an <%ae>") or ""

    changed = [p.strip() for p in changed_raw.splitlines() if p.strip()]

    # 2. Forbidden paths, file sizes, identity, leaks, Python UTF-8, handoff.
    bad = forbidden_paths(changed)
    if bad:
        fails.append(f"[E2:forbidden-paths] PR touches forbidden files: {', '.join(bad)}. Fix: remove them from the branch.")
    for rel, sz in oversized_paths(changed, top):
        fails.append(f"[E9:file-size] `{rel}` is {sz / (1024 * 1024):.1f} MB (cap 5.0 MB). Fix: remove generated bulk.")
    want_ident = configured_identity(top)
    if want_ident:
        for author in dict.fromkeys(a.strip() for a in authors_raw.splitlines() if a.strip()):
            mm = identity_mismatch(author, want_ident)
            if mm:
                fails.append(f"[E2:commit-identity] {mm}. Fix: rewrite commits with `{want_ident}`.")
    custom_terms = load_terms(top) + load_wrong_names(top)
    for lk in added_line_leaks(diff_text, DEFAULT_CODE_LEAK_PATTERNS, custom_terms=custom_terms)[:5]:
        fails.append(f"[E2:pr-leak] {lk['name']} in `{lk['file']}` (`{lk['match'][:60]}`). Fix: strip private data.")
    for py_hit in check_python_utf8_in_diff(diff_text, repo_root=top)[:5]:
        fails.append(f"[E19:python-utf8] `{py_hit['file']}` adds `{py_hit['snippet']}` without `encoding=\"utf-8\"`.")
    hv = check_handoff_consistency(top)
    if not hv.is_allow:
        fails.append(hv.format_message())

    # 3. Rule budget check (E21).
    for hit in scan_rule_budgets(top):
        if hit["status"] == "over_cap":
            fails.append(f"[E21:rule-budget] `{hit['path']}` is {hit['bytes']} B (> {hit['cap']} B cap). Fix: trim or move detail into skills/.")

    # 4. E27 repo AGENTS.md lint: fail/warn only on what this branch introduced.
    notes: list[str] = []
    new_md, old_md = lint_and_split(top, base=base, notes=notes)
    for f in new_md:
        (fails if f.fail else notes).append(f"[{f.rule}] {f.path}:{f.line} {f.message}")
    if old_md:
        notes.append(f"[E27:agents-md] {len(old_md)} older AGENTS.md finding(s), not from this branch (not blocking; `cli_gate.py agents-md` lists them).")

    # 5. Gate-integrity diff scanner (scripts/gate_diff.py: RH-1..RH-16, PL-2) if available.
    gate_diff_script = _find_gate_diff(args.gate_diff)
    gate_note = "gate_diff.py not present (skipped)"
    if gate_diff_script is not None:
        tmp_diff = None
        try:
            with tempfile.NamedTemporaryFile("w", suffix=".diff", encoding="utf-8", delete=False) as tf:
                tf.write(diff_text)
                tmp_diff = tf.name
            cmd = [sys.executable, "-B", str(gate_diff_script), "--diff", tmp_diff]
            if args.log:
                cmd.extend(["--log", args.log])
            res = subprocess.run(cmd, cwd=top, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=20)
            if res.returncode != 0:
                detail = (res.stdout + "\n" + res.stderr).strip()
                fails.append(f"[E20:gate-diff] gate_diff.py reported reward-hacking / zero-run-green findings:\n{detail}")
            gate_note = f"gate_diff.py ({gate_diff_script.name}) ran"
        except (OSError, subprocess.SubprocessError) as exc:
            gate_note = f"gate_diff.py error ({exc})"
        finally:
            if tmp_diff:
                try:
                    os.unlink(tmp_diff)
                except OSError:
                    pass

    for n in notes:
        sys.stdout.write(f"note: {n}\n")
    if fails:
        sys.stderr.write(f"pawstack cli_gate pre-pr FAILED ({gate_note}):\n")
        for f in fails:
            sys.stderr.write(f"- {f}\n")
        return 1
    sys.stdout.write(f"pawstack cli_gate pre-pr: PASS ({gate_note}, {len(changed)} file(s) checked)\n")
    return 0


def _cmd_receipt(args: argparse.Namespace) -> int:
    p = Path(args.receipt_path)
    if not p.is_file():
        sys.stderr.write(f"[pawstack:E7:run-receipt] File not found: {p}. Fix: pass a valid run-receipt JSON path.\n")
        return 1
    try:
        data = json.loads(p.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        sys.stderr.write(f"[pawstack:E7:run-receipt] Invalid JSON in {p}: {exc}. Fix: write valid receipt JSON.\n")
        return 1
    v = validate_run_receipt(data)
    if not v.is_allow:
        sys.stderr.write(v.format_message() + "\n")
        return 1
    sys.stdout.write(f"pawstack cli_gate receipt: PASS ({p})\n")
    return 0


def _cmd_budget(args: argparse.Namespace) -> int:
    cwd = args.repo or os.getcwd()
    hits = scan_rule_budgets(cwd, home_dir=args.home, warn_bytes=args.warn, cap_bytes=args.cap)
    over = [h for h in hits if h["status"] == "over_cap"]
    for h in hits:
        sys.stdout.write(f"{h['status'].upper():8s} {h['bytes']:7d} B  {h['path']}\n")
    if not hits:
        sys.stdout.write(f"pawstack cli_gate budget: PASS (all always-on rule files < {args.warn} B)\n")
        return 0
    if over:
        sys.stderr.write(f"[pawstack:E21:rule-budget] {len(over)} rule file(s) exceed {args.cap} B cap. Fix: trim or offload to skills/.\n")
        return 1
    return 0


def _cmd_agents_md(args: argparse.Namespace) -> int:
    top = args.repo or git_run(os.getcwd(), "rev-parse", "--show-toplevel") or os.getcwd()
    found = lint_repo(top)
    for f in found:
        sys.stdout.write(f"{'FAIL' if f.fail else 'WARN'} {f.format()}\n")
    if not found:
        sys.stdout.write("pawstack cli_gate agents-md: PASS (no findings)\n")
    return 1 if any(f.fail for f in found) else 0


def _cmd_freeze(args: argparse.Namespace) -> int:
    cwd = args.repo or os.getcwd()
    sid = args.session or os.environ.get("CLAUDE_SESSION_ID") or os.environ.get("HERMES_SESSION_ID") or "unknown"
    if args.freeze_action == "set":
        if not args.dir:
            sys.stderr.write("[pawstack:E12:freeze] Missing directory argument. Fix: `cli_gate.py freeze set <dir>`.\n")
            return 1
        target = os.path.abspath(os.path.join(cwd, os.path.expanduser(args.dir)))
        set_freeze_root(target, session_id=sid, cwd=cwd)
        sys.stdout.write(f"pawstack freeze active: {target}\n")
        return 0
    if args.freeze_action == "clear":
        clear_freeze_root(session_id=sid, cwd=cwd)
        sys.stdout.write("pawstack freeze cleared.\n")
        return 0
    active = get_freeze_root(cwd=cwd, session_id=sid)
    sys.stdout.write(f"pawstack freeze: {active or '(inactive)'}\n")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="cli_gate.py", description="pawstack direct Python CLI gate (no sh.exe required)")
    sub = p.add_subparsers(dest="command", required=True)

    pc = sub.add_parser("pre-commit", help="Run pre-commit privacy, identity, size, lockfile, UTF-8, and handoff checks")
    pc.add_argument("--repo", default=None)
    pc.set_defaults(func=_cmd_pre_commit)

    pp = sub.add_parser("pre-push", help="Run pre-push default-branch, fresh-commit leak/identity, and ci-local checks")
    pp.add_argument("--repo", default=None)
    pp.add_argument("--remote", default="")
    pp.add_argument("--remote-url", default="")
    pp.add_argument("--no-ci-local", action="store_true")
    pp.add_argument("--stdin", action="store_true", help="Read git pre-push refspec lines from stdin")
    pp.set_defaults(func=_cmd_pre_push)

    pr = sub.add_parser("pre-pr", help="Run PR-wide privacy, budget, and gate_diff.py integrity checks")
    pr.add_argument("--repo", default=None)
    pr.add_argument("--base", default=None)
    pr.add_argument("--gate-diff", default=None)
    pr.add_argument("--log", default=None)
    pr.set_defaults(func=_cmd_pre_pr)

    rc = sub.add_parser("receipt", help="Validate a completion run-receipt JSON file (E7)")
    rc.add_argument("receipt_path")
    rc.set_defaults(func=_cmd_receipt)

    bg = sub.add_parser("budget", help="Check always-on rule-file byte budgets incl. .agents/rules/*.md (E21)")
    bg.add_argument("--repo", default=None)
    bg.add_argument("--home", default=None)
    bg.add_argument("--warn", type=int, default=RULE_BUDGET_WARN_BYTES)
    bg.add_argument("--cap", type=int, default=RULE_BUDGET_CAP_BYTES)
    bg.set_defaults(func=_cmd_budget)

    am = sub.add_parser("agents-md", help="Lint repo AGENTS.md/CLAUDE.md/GEMINI.md: dead paths and commands, duplicates, budget, leaks (E27)")
    am.add_argument("--repo", default=None)
    am.set_defaults(func=_cmd_agents_md)

    fr = sub.add_parser("freeze", help="Set, clear, or inspect the fail-closed /freeze edit boundary (E12)")
    fr.add_argument("freeze_action", choices=["set", "clear", "show"])
    fr.add_argument("dir", nargs="?", default=None)
    fr.add_argument("--session", default=None)
    fr.add_argument("--repo", default=None)
    fr.set_defaults(func=_cmd_freeze)

    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
