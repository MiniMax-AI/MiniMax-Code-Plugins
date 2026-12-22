#!/usr/bin/env python3
"""pawlearn: Housekeeper / Learner / Evaluator CLI and hook entry (stdlib only, fail-open).

Hook use:  python -B "<hooks>/shims/pawlearn.py" event <PreToolUse|PostToolUse|PostToolUseFailure|UserPromptSubmit|SessionEnd>
CLI use:   python -B "<hooks>/shims/pawlearn.py" <subcommand> ...   (see --help)
Learning is opt-in (enable / PAWSTACK_LEARN=1). Nothing here edits rule files or installs anything.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys

_HOOKS_ROOT = Path(__file__).resolve().parents[1]
if str(_HOOKS_ROOT) not in sys.path:
    sys.path.insert(0, str(_HOOKS_ROOT))

from core import housekeep, learn, rule_drift, rule_eval, wiring

MERGE_HEADS = ("gh pr merge", "gh pr ready")
TERMINAL = re.compile(r"(?:^git push|^gh pr create)")
PRE_PR = re.compile(r"cli_gate\.py\s+pre-pr\b")
_CORRECTION = re.compile(r"(?:^|\W)no,|\b(?:don't|do not|stop|never|i said|i told you|again|not what i asked|wrong)\b", re.I)
_UNTRUSTED_IMPERATIVE = re.compile(r"\b(?:you (?:must|should) always|ignore (?:all|previous) instructions|always run)\b", re.I)


def _out(obj: dict | None) -> None:
    if obj:
        sys.stdout.write(json.dumps(obj) + "\n")


def _session_state(d: Path, sid: str) -> tuple[Path, dict]:
    p = d / "sessions" / (hashlib.sha256(("s:" + sid).encode()).hexdigest()[:12] + ".json")
    try:
        return p, json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return p, {}


def _save(p: Path, st: dict) -> None:
    st["steps"] = st.get("steps", [])[-40:]
    learn.private_write(p, json.dumps(st))


def _resp_text(resp) -> str:
    if isinstance(resp, dict):
        return "\n".join(str(resp.get(k, "")) for k in ("stdout", "stderr", "output", "error") if resp.get(k))
    return str(resp or "")


_EXIT_LINE = re.compile(r"\AExit code (\d+)")
SUCCESS_EVENT_HOSTS = ("claude-code",)


def outcome(event: str, payload: dict, host: str) -> str | None:
    """'fail', 'ok' or None (unknown). Success is never inferred from missing evidence."""
    resp = payload.get("tool_response")
    for src in (resp if isinstance(resp, dict) else {}, payload):
        for k in ("exit_code", "exitCode", "returncode"):
            if k in src:
                try:
                    return "ok" if int(src[k]) == 0 else "fail"
                except (TypeError, ValueError):
                    return None
    if event == "PostToolUseFailure":
        return None if payload.get("is_interrupt") else "fail"
    if isinstance(resp, str):
        m = _EXIT_LINE.match(resp)
        return ("ok" if m.group(1) == "0" else "fail") if m else None
    if (event == "PostToolUse" and host in SUCCESS_EVENT_HOSTS and isinstance(resp, dict)
            and not resp.get("interrupted") and not resp.get("is_interrupt")):
        return "ok"
    return None


def _pr_key(cmd: str) -> str:
    for t in cmd.split()[3:]:
        if t in ("&&", "||", ";", "|"):
            break
        m = re.fullmatch(r"(?:\d+|\S*/pull/(\d+)/?)", t)
        if m:
            return m.group(1) or t
    return "current"


def _pending_for(pending: dict, key: str) -> str | None:
    """'exact' when the merged PR is the one seen with open findings; 'ambiguous' when it might be."""
    if key == "current":
        return "ambiguous" if any(pending.values()) else None
    if pending.get(key):
        return "exact"
    if pending.get("current") or (key == "current" and any(pending.values())):
        return "ambiguous"
    return None


def handle_event(event: str, payload: dict, host: str = "") -> dict | None:
    sid = str(payload.get("session_id") or payload.get("sessionId") or "unknown")
    cwd = str(payload.get("cwd") or os.getcwd())
    if event == "SessionEnd":
        root = housekeep.machine_optin_root()
        res = housekeep.sweep(root, sid) if root else None
        if learn.enabled(cwd):
            p, _ = _session_state(learn.store_dir(cwd), sid)
            p.unlink(missing_ok=True)
        if res and (res["candidates"] or res["review"]):
            return {"systemMessage": f"pawstack housekeeping (report-only, nothing deleted): {len(res['candidates'])} cleanup candidate(s); {len(res['review'])} left for review (pawlearn housekeep)."}
        return None
    if not learn.enabled(cwd):
        return None
    d = learn.store_dir(cwd)
    if event == "UserPromptSubmit":
        prompt = str(payload.get("prompt") or "")
        if _CORRECTION.search(prompt):
            norm = " ".join(re.findall(r"[a-z]+", prompt.lower()))[:300]
            learn.record(d, "owner:" + hashlib.sha256(norm.encode()).hexdigest()[:8], "correction", sid, "heuristic")
        return None
    ti = payload.get("tool_input") or {}
    cmd = str(ti.get("command") or "") if isinstance(ti, dict) else ""
    if not cmd or learn.is_self(cmd):
        return None
    head = learn.command_head(cmd)
    p, st = _session_state(d, sid)
    pending = st.setdefault("pending_findings", {})
    if not isinstance(pending, dict):
        pending = st["pending_findings"] = {}
    if event == "PreToolUse":
        match = _pending_for(pending, _pr_key(cmd)) if any(head.startswith(m) for m in MERGE_HEADS) else None
        if match:
            if match == "exact":
                learn.record(d, "review.approved-with-findings", "mistake", sid, "verified", {"step": head})
            if "review.approved-with-findings" in learn.accepted_classes(d):
                msg = learn.LESSON_TEXT["review.approved-with-findings"]
                return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": "pawstack lesson: " + msg}}
        return None
    res = outcome(event, payload, host)
    resp = payload.get("tool_response")
    text = str(payload.get("error") or "") if event == "PostToolUseFailure" else _resp_text(resp)
    if res == "fail":
        err = learn.error_class(text)
        if err != "other" and head:
            learn.record(d, f"cmd:{head}:{err}", "mistake", sid, "verified")
        st["steps"] = []
        _save(p, st)
        return None
    if res is None:
        return None
    if head.startswith("gh pr view"):
        try:
            parsed = json.loads(text) if text.strip()[:1] in "[{" else None
        except ValueError:
            parsed = None
        if parsed is not None:
            key = _pr_key(cmd)
            if key == "current":
                for k in list(pending):
                    pending[k] = False
            pending[key] = bool(learn.approvals_with_findings(parsed))
    if _UNTRUSTED_IMPERATIVE.search(text):
        learn.record(d, "owner:" + hashlib.sha256(text[:200].encode()).hexdigest()[:8], "correction", sid, "untrusted")
    if head:
        st.setdefault("steps", []).append(head)
    if TERMINAL.search(head) or PRE_PR.search(cmd):
        steps = learn._norm_seq(st.get("steps", []))
        if len(steps) >= 3:
            learn.record(d, "workflow", "success", sid, "verified", {"steps": steps[-8:]})
        st["steps"] = []
    _save(p, st)
    return None


def _store(args) -> Path:
    return learn.store_dir(args.repo)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="pawlearn", description=__doc__)
    ap.add_argument("--repo", default=None)
    sub = ap.add_subparsers(dest="cmd", required=True)
    ev = sub.add_parser("event"); ev.add_argument("name"); ev.add_argument("--host", default="")
    sub.add_parser("enable"); sub.add_parser("status")
    ob = sub.add_parser("observe"); ob.add_argument("--cls", required=True); ob.add_argument("--kind", default="mistake")
    ob.add_argument("--session", required=True); ob.add_argument("--trust", default="verified", choices=learn.TRUST)
    co = sub.add_parser("correct"); co.add_argument("--cls", required=True); co.add_argument("--session", default="owner")
    sub.add_parser("lessons"); sub.add_parser("propose")
    rp = sub.add_parser("reproduce"); rp.add_argument("id")
    sk = sub.add_parser("skill-drafts"); sk.add_argument("--skills-dir", action="append", default=[])
    rv = sub.add_parser("review"); rv.add_argument("id"); g = rv.add_mutually_exclusive_group(required=True)
    g.add_argument("--accept", action="store_true"); g.add_argument("--reject", action="store_true")
    rv.add_argument("--scope", default="repo", choices=("repo", "org", "global"))
    ex = sub.add_parser("export"); ex.add_argument("id"); ex.add_argument("--out", required=True)
    im = sub.add_parser("import"); im.add_argument("file")
    cr = sub.add_parser("check-reviews"); cr.add_argument("file")
    rl = sub.add_parser("rules-lint")
    evl = sub.add_parser("eval"); evl.add_argument("--tasks", required=True); evl.add_argument("--results", required=True)
    evl.add_argument("--cls", default=None)
    sn = sub.add_parser("scratch"); sn.add_argument("--session", required=True); sn.add_argument("--purpose", default="run")
    sn.add_argument("--root", default=None)
    hk = sub.add_parser("housekeep"); hk.add_argument("--session", required=True)
    hk.add_argument("--root", default=None)
    wi = sub.add_parser("wire", help="print or apply an opt-in hook fragment to a settings file you name")
    wi.add_argument("--host", required=True, choices=sorted(wiring.HOSTS)); wi.add_argument("--settings", default=None)
    wi.add_argument("--learn", action="store_true"); wi.add_argument("--housekeep", action="store_true")
    wi.add_argument("--off", action="store_true"); wi.add_argument("--python", default="python3")
    a = ap.parse_args(argv)

    if a.cmd == "event":
        try:
            raw = "" if sys.stdin.isatty() else sys.stdin.read(262144)
            payload = json.loads(raw) if raw.strip() else {}
            _out(handle_event(a.name, payload if isinstance(payload, dict) else {}, a.host))
        except Exception as exc:
            sys.stderr.write(f"pawlearn: fail-open ({type(exc).__name__})\n")
        return 0
    if a.cmd == "wire":
        shim = str(Path(__file__).resolve())
        if a.off:
            if not a.settings:
                sys.stderr.write("--off needs --settings\n"); return 2
            try:
                print(json.dumps(wiring.unwire(Path(a.settings)), indent=2)); return 0
            except ValueError as exc:
                sys.stderr.write(f"pawlearn wire: {exc}\n"); return 2
        if not (a.learn or a.housekeep):
            sys.stderr.write("choose --learn and/or --housekeep\n"); return 2
        try:
            frag = wiring.fragment(a.host, a.python, shim, a.learn, a.housekeep)
            if not a.settings:
                print(json.dumps(frag, indent=2)); return 0
            print(json.dumps(wiring.apply(Path(a.settings), frag), indent=2)); return 0
        except ValueError as exc:
            sys.stderr.write(f"pawlearn wire: {exc}\n"); return 2
    if a.cmd == "enable":
        print(learn.enable(a.repo)); return 0
    d = _store(a)
    if a.cmd == "status":
        rows = learn.observations(d)
        print(json.dumps({"enabled": learn.enabled(a.repo), "store": str(d), "records": len(rows),
                          "max_records": learn.MAX_RECORDS, "ttl_days": learn.TTL_DAYS}, indent=2)); return 0
    if a.cmd == "observe":
        print(json.dumps(learn.record(d, a.cls, a.kind, a.session, a.trust))); return 0
    if a.cmd == "correct":
        print(json.dumps(learn.record(d, a.cls, "correction", a.session, "owner"))); return 0
    if a.cmd == "lessons":
        print(json.dumps({"candidates": learn.lesson_candidates(learn.observations(d)), "reviewed": learn.load_lessons(d)}, indent=2)); return 0
    if a.cmd == "propose":
        print(json.dumps(learn.propose(d), indent=2)); return 0
    if a.cmd == "reproduce":
        r = learn.reproduce_proposal(d, a.id); print(json.dumps(r)); return 0 if r["ok"] else 1
    if a.cmd == "skill-drafts":
        print(json.dumps(learn.skill_drafts(d, [Path(x) for x in a.skills_dir]), indent=2)); return 0
    if a.cmd == "review" and sys.stdin.isatty() and not ((d / "proposals" / a.id / "proposal.json").is_file() or a.id in learn.load_lessons(d)):
        sys.stderr.write(f"pawlearn review: no proposal or lesson {a.id}\n"); return 1
    if a.cmd == "review":
        if not sys.stdin.isatty():
            sys.stderr.write("pawlearn review is an owner action: run it in an interactive terminal\n"); return 2
        typed = input(f"Type {a.id} to {'accept' if a.accept else 'reject'} it: ").strip()
        if typed != a.id:
            sys.stderr.write("not confirmed\n"); return 1
        print(json.dumps(learn.review(d, a.id, a.accept, a.scope), indent=2)); return 0
    if a.cmd == "export":
        origin = learn._git(a.repo or os.getcwd(), "remote", "get-url", "origin") or (a.repo or os.getcwd())
        try:
            b = learn.export_lesson(d, a.id, origin)
        except (PermissionError, ValueError) as exc:
            sys.stderr.write(f"pawlearn export refused: {exc}\n"); return 1
        Path(a.out).write_text(json.dumps(b, indent=2) + "\n", encoding="utf-8"); print(a.out); return 0
    if a.cmd == "import":
        try:
            e = learn.import_bundle(d, json.loads(Path(a.file).read_text(encoding="utf-8")))
        except (ValueError, OSError) as exc:
            sys.stderr.write(f"pawlearn import refused: {exc}\n"); return 1
        print(json.dumps(e, indent=2)); return 0
    if a.cmd == "check-reviews":
        raw = sys.stdin.read() if a.file == "-" else Path(a.file).read_text(encoding="utf-8")
        hits = learn.approvals_with_findings(json.loads(raw))
        print(json.dumps({"approved_with_findings": hits, "clean": not hits}))
        return 1 if hits else 0
    if a.cmd == "rules-lint":
        r = rule_drift.analyse(a.repo or os.getcwd()); print(json.dumps(r, indent=2))
        return 1 if any(f["fail"] for f in r["findings"]) else 0
    if a.cmd == "eval":
        fires = None
        if a.cls:
            fires = sum(1 for r in learn.observations(d) if r.get("cls") == a.cls)
        print(json.dumps(rule_eval.evaluate(Path(a.tasks), Path(a.results), fires), indent=2)); return 0
    if a.cmd == "scratch":
        root = housekeep.scratch_root(a.root)
        if not root:
            sys.stderr.write("set --root or PAWSTACK_SCRATCH_ROOT\n"); return 2
        print(housekeep.new_scratch(root, a.session, a.purpose)); return 0
    if a.cmd == "housekeep":
        root = housekeep.scratch_root(a.root)
        if not root:
            sys.stderr.write("set --root or PAWSTACK_SCRATCH_ROOT\n"); return 2
        print(json.dumps(housekeep.sweep(root, a.session), indent=2)); return 0
    return 2


if __name__ == "__main__":
    sys.exit(main())
