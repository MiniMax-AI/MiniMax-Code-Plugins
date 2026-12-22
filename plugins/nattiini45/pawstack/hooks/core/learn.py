"""Learner: opt-in, local, class-level evidence store, lessons, proposals and sharing.

Records hold classes, hashes and counts only: never transcript, command or file bodies.
Nothing here edits rule files, installs skills or activates hooks; output is reviewable data.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time
from typing import Any, Iterable

FORMAT = "pawstack-lesson/1"
MAX_RECORDS = 2000
TTL_DAYS = 90
SELF_MARKERS = ("pawlearn", "learn_hook", "pawstack-learn")
TRUST = ("verified", "owner", "heuristic", "untrusted")

# ---------------------------------------------------------------- store


def _git(top: str, *args: str) -> str:
    try:
        r = subprocess.run(["git", "-C", top, *args], capture_output=True, text=True, timeout=5)
        return r.stdout.strip() if r.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def store_dir(repo: str | None = None) -> Path:
    """Local private store: $PAWSTACK_LEARN_DIR, else <git-common-dir>/pawstack-learn (never committed)."""
    env = os.environ.get("PAWSTACK_LEARN_DIR")
    if env:
        return Path(env)
    top = repo or os.getcwd()
    common = _git(top, "rev-parse", "--path-format=absolute", "--git-common-dir")
    base = Path(common) if common else Path(top) / ".git"
    return base / "pawstack-learn"


def enabled(repo: str | None = None) -> bool:
    if os.environ.get("PAWSTACK_LEARN") == "0":
        return False
    if os.environ.get("PAWSTACK_LEARN") == "1":
        return True
    return (store_dir(repo) / "enabled").is_file()


def private_dir(d: Path) -> Path:
    d.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(d, 0o700)
    return d


def private_write(p: Path, text: str) -> None:
    private_dir(p.parent)
    tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(text)
    os.chmod(tmp, 0o600)
    os.replace(tmp, p)


def enable(repo: str | None = None) -> Path:
    d = private_dir(store_dir(repo))
    private_write(d / "enabled", "opt-in\n")
    return d


def _h(text: str, n: int = 12) -> str:
    return hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()[:n]


def _read_jsonl(p: Path) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    try:
        for line in p.read_text(encoding="utf-8").splitlines():
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if isinstance(row, dict):
                out.append(row)
    except OSError:
        return out
    return out


def _write_jsonl(p: Path, rows: list[dict[str, Any]]) -> None:
    private_write(p, "".join(json.dumps(r, sort_keys=True) + "\n" for r in rows))


def observations(d: Path) -> list[dict[str, Any]]:
    return _read_jsonl(d / "observations.jsonl")


def prune(rows: list[dict[str, Any]], now: float | None = None) -> list[dict[str, Any]]:
    """Bounded lifecycle: drop records older than TTL_DAYS, keep the newest MAX_RECORDS."""
    now = time.time() if now is None else now
    keep = [r for r in rows if now - float(r.get("ts", 0)) <= TTL_DAYS * 86400]
    return keep[-MAX_RECORDS:]


def record(d: Path, cls: str, kind: str, session: str, trust: str, meta: dict[str, Any] | None = None,
           now: float | None = None) -> dict[str, Any] | None:
    if trust not in TRUST or not cls or any(m in cls for m in SELF_MARKERS):
        return None
    row = {
        "ts": round(time.time() if now is None else now, 3),
        "cls": cls,
        "kind": kind,
        "session": _h("s:" + session),
        "trust": trust,
        "meta": {k: v for k, v in (meta or {}).items() if isinstance(v, (str, int, bool, list)) and len(str(v)) <= 200},
    }
    rows = prune(observations(d) + [row], now)
    _write_jsonl(d / "observations.jsonl", rows)
    return row


# ---------------------------------------------------------------- detectors (trusted, built-in only)

_FINDING_MARKERS = {
    "severity-tag": re.compile(r"\[(?:P[0-3]|high|medium|low|nit|minor|major)\]|\b(?:high|medium|low)[- ]severity\b", re.I),
    "findings-heading": re.compile(r"^\s*#+\s*(?:non-blocking\s+)?(?:findings|issues|suggestions|concerns)\b", re.I | re.M),
    "findings-count": re.compile(r"\b([1-9]\d*)\s+(?:non-blocking\s+)?(?:findings?|issues?|suggestions?|comments? to address)\b", re.I),
    "open-checkbox": re.compile(r"^\s*[-*]\s+\[ \]\s+\S", re.M),
    "numbered-finding": re.compile(r"^\s*(?:\d+[.)]|[-*])\s+\*{0,2}(?:finding|issue|bug|nit)\b", re.I | re.M),
    "open-count": re.compile(r"\*\*[1-9]\d*\s+blocking\*\*|[·|]\s*[1-9]\d*\s+non-blocking\b", re.I),
    "finding-table-row": re.compile(r"^\|\s*(?:blocker|major|minor|nit|info|low|medium|high)\s*\|\s*\*\*F\d+\*\*", re.I | re.M),
}
_CLEAN = re.compile(r"\b(?:no|zero|0)\s+(?:open\s+|remaining\s+|non-blocking\s+)?(?:findings|issues|concerns)\b", re.I)


_STRUCTURED = re.compile(r"\*\*(\d+)\s+blocking\*\*[^\n]*?[·|]\s*(\d+)\s+non-blocking\b", re.I)
_RESOLVED_ROW = re.compile(r"^\|.*\|\s*(?:~~)?(?:fixed|resolved|closed|done|addressed)(?:~~)?\s*\|?\s*$", re.I | re.M)
_FIXED_BEFORE = re.compile(r"\b(?:fix(?:es|ed)?|resolve[sd]?|address(?:es|ed)?|close[sd]?)\s+(?:\w+\s+){0,2}$", re.I)
_FIXED_AFTER = re.compile(r"^\s+(?:\w+\s+){0,2}?(?:were|was|have\s+been|has\s+been|are|got)\s+(?:all\s+|now\s+)?(?:fixed|resolved|addressed|closed)\b", re.I)


def review_findings(body: str) -> list[str]:
    """Marker classes of unresolved findings in an approval body ([] means clean).

    An explicit structured count (**N blocking** · M non-blocking) is authoritative when present.
    """
    text = body or ""
    m = _STRUCTURED.search(text)
    if m:
        return ["open-count"] if int(m.group(1)) + int(m.group(2)) > 0 else []
    text = _RESOLVED_ROW.sub("", text)
    fc = _FINDING_MARKERS["findings-count"]
    text = fc.sub(lambda x: "" if (_FIXED_BEFORE.search(text[max(0, x.start() - 40):x.start()])
                                   or _FIXED_AFTER.match(text[x.end():x.end() + 60])) else x.group(0), text)
    hits = [name for name, rx in _FINDING_MARKERS.items() if rx.search(text)]
    if hits == ["findings-heading"] and _CLEAN.search(text):
        return []
    if not hits and _CLEAN.search(text):
        return []
    return hits


def approvals_with_findings(payload: Any) -> list[dict[str, Any]]:
    """Accept gh pr view --json reviews output, a list of reviews, or one review.

    Only each reviewer's latest non-comment review counts (by submittedAt, then list order).
    """
    if isinstance(payload, dict) and "reviews" in payload:
        payload = payload["reviews"]
    if isinstance(payload, dict):
        payload = [payload]
    latest: dict[str, tuple[tuple[str, int], int, dict[str, Any]]] = {}
    for i, rv in enumerate(payload if isinstance(payload, list) else []):
        if not isinstance(rv, dict) or str(rv.get("state", "")).upper() in ("COMMENTED", "PENDING"):
            continue
        author = rv.get("author")
        who = str(author.get("login", "")) if isinstance(author, dict) else str(author or "")
        key = who or f"#{i}"
        order = (str(rv.get("submittedAt") or rv.get("submitted_at") or ""), i)
        if key not in latest or order >= latest[key][0]:
            latest[key] = (order, i, rv)
    out = []
    for _, i, rv in sorted(latest.values(), key=lambda x: x[1]):
        if str(rv.get("state", "")).upper() != "APPROVED":
            continue
        marks = review_findings(str(rv.get("body", "")))
        if marks:
            out.append({"index": i, "markers": marks})
    return out


_ERR_CLASSES = [
    ("non-fast-forward", re.compile(r"non-fast-forward|fetch first|\[rejected\]", re.I)),
    ("merge-conflict", re.compile(r"CONFLICT \(|merge conflict", re.I)),
    ("module-not-found", re.compile(r"ModuleNotFoundError|Cannot find module|No module named", re.I)),
    ("command-not-found", re.compile(r"command not found|is not recognized as", re.I)),
    ("permission-denied", re.compile(r"permission denied|EACCES", re.I)),
    ("test-failure", re.compile(r"\bFAILED\b|AssertionError|\d+ failed", re.I)),
    ("timeout", re.compile(r"timed? ?out", re.I)),
]
_WORD = re.compile(r"^[a-z][a-z0-9_.-]{0,30}$")


_SUBCMD = {"git", "gh", "npm", "pnpm", "yarn", "bun", "docker", "uv", "cargo", "go", "pip", "kubectl", "make"}
_THIRD = {("docker", "compose"), ("npm", "run"), ("pnpm", "run"), ("yarn", "run"), ("bun", "run"), ("uv", "run")}
_PY = {"python", "python3", "py"}


def command_head(command: str) -> str:
    """Program plus known subcommand words only; arguments, values, paths and flags are dropped (no bodies)."""
    toks = [t for t in (command or "").strip().split()]
    if not toks:
        return ""
    prog = toks[0].rsplit("/", 1)[-1]
    if not _WORD.match(prog):
        return ""
    head = [prog]
    rest = []
    for t in toks[1:]:
        if t in ("&&", "||", ";", "|"):
            break
        rest.append(t)
    if prog in _PY:
        for t in rest:
            if t.endswith(".py"):
                base = t.rsplit("/", 1)[-1]
                if _WORD.match(base):
                    head.append(base)
                break
            if not t.startswith("-"):
                break
        else:
            return prog
        return " ".join(head)
    if prog not in _SUBCMD or not rest or rest[0].startswith("-") or not _WORD.match(rest[0]):
        return prog
    head.append(rest[0])
    third = rest[1] if len(rest) > 1 else ""
    if (prog == "gh" or (prog, rest[0]) in _THIRD) and third and not third.startswith("-") and _WORD.match(third):
        head.append(third)
    return " ".join(head)


def error_class(output: str) -> str:
    for name, rx in _ERR_CLASSES:
        if rx.search(output or ""):
            return name
    return "other"


def is_self(command: str) -> bool:
    return any(m in (command or "") for m in SELF_MARKERS)


# ---------------------------------------------------------------- lessons


def _owner_dir(d: Path) -> Path:
    return d / "lessons"


def lesson_candidates(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Promote a class seen in >=2 independent verified sessions, or after one explicit owner correction.

    Retries inside one session count once; prompt-heuristic and untrusted rows never promote.
    """
    by: dict[str, dict[str, Any]] = {}
    for r in rows:
        if r.get("kind") not in ("mistake", "correction"):
            continue
        c = by.setdefault(r["cls"], {"cls": r["cls"], "verified": set(), "owner": set(), "untrusted": 0, "heuristic": set(), "meta": {}})
        t = r.get("trust")
        if t == "verified":
            c["verified"].add(r["session"])
        elif t == "owner":
            c["owner"].add(r["session"])
        elif t == "heuristic":
            c["heuristic"].add(r["session"])
        else:
            c["untrusted"] += 1
        c["meta"].update(r.get("meta") or {})
    out = []
    for c in by.values():
        v, o = len(c["verified"]), len(c["owner"])
        h = len(c["heuristic"])
        promoted = v >= 2 or o >= 1
        reason = (
            f"{v} independent verified session(s), {o} explicit owner correction(s)"
            + (f", {h} prompt-heuristic hit(s) (never promote; confirm with pawlearn correct)" if h else "")
            + (f", {c['untrusted']} untrusted ignored" if c["untrusted"] else "")
        )
        out.append({"cls": c["cls"], "id": "L-" + _h(c["cls"], 8), "promoted": promoted, "evidence": {
            "verified_sessions": v, "owner_signals": o, "heuristic_hits": h, "untrusted_ignored": c["untrusted"]}, "reason": reason, "meta": c["meta"]})
    return sorted(out, key=lambda x: (not x["promoted"], x["cls"]))


LESSON_TEXT = {
    "review.approved-with-findings": "An approval whose body lists unresolved findings is not a clean review: reproduce or triage each finding before calling the PR ready or merging.",
}


def lesson_statement(cls: str, meta: dict[str, Any]) -> str:
    if cls in LESSON_TEXT:
        return LESSON_TEXT[cls]
    if cls.startswith("cmd:"):
        _, head, err = cls.split(":", 2)
        fix = {
            "non-fast-forward": "fetch and integrate the remote branch first",
            "module-not-found": "install or activate the project environment first",
            "command-not-found": "check the tool exists on this host first",
            "merge-conflict": "fetch and merge the base before editing shared files",
            "test-failure": "run the failing test locally before pushing",
        }.get(err, "check its precondition first")
        return f"`{head}` repeatedly failed with {err}: {fix}."
    if cls.startswith("owner:"):
        return "Owner restated a correction (wording withheld by default; attach it with `pawlearn correct --text`)."
    return f"Repeated failure class {cls}."


# ---------------------------------------------------------------- proposals (data only)

_FIXTURES = {
    "review.approved-with-findings": (
        {"reviews": [{"state": "APPROVED", "body": "**Example Review** (review, `0000000000`)\n\nNothing blocks.\n\n"
                      "**0 blocking** (blocker/major) \u00b7 2 non-blocking\n\n| | Finding | Where |\n|---|---|---|\n"
                      "| minor | **F1** example finding one | `a.py:1` |\n| minor | **F2** example finding two | `b.py:2` |"}]},
        {"reviews": [{"state": "APPROVED", "body": "**Example Review** (re-review, `0000000001`)\n\nBoth prior findings are resolved.\n\n"
                      "**0 blocking** (blocker/major) \u00b7 0 non-blocking\n\nFixed since the last review: ~~F1~~ example, ~~F2~~ example"}]},
    ),
}


def _fixture_for(cls: str, meta: dict[str, Any]) -> tuple[Any, Any] | None:
    if cls in _FIXTURES:
        return _FIXTURES[cls]
    if cls.startswith("cmd:"):
        _, head, err = cls.split(":", 2)
        sample = {
            "non-fast-forward": "! [rejected] main -> main (fetch first)",
            "module-not-found": "ModuleNotFoundError: No module named 'example'",
            "command-not-found": "example: command not found",
            "merge-conflict": "CONFLICT (content): Merge conflict in example.txt",
            "test-failure": "FAILED tests/test_example.py::test_one",
            "permission-denied": "Permission denied",
            "timeout": "operation timed out",
        }.get(err)
        if sample is None:
            return None
        return ({"command": head + " example-arg", "exit_code": 1, "output": sample},
                {"command": head + " example-arg", "exit_code": 0, "output": "ok"})
    return None


def reproduce(cls: str, dirty: Any, clean: Any) -> dict[str, Any]:
    """Run the trusted built-in detector on fixture data. Never executes proposal content."""
    def fires(x: Any) -> bool:
        if cls == "review.approved-with-findings":
            return bool(approvals_with_findings(x))
        if cls.startswith("cmd:"):
            _, head, err = cls.split(":", 2)
            return (isinstance(x, dict) and int(x.get("exit_code", 0)) != 0
                    and command_head(str(x.get("command", ""))) == head and error_class(str(x.get("output", ""))) == err)
        return False
    d, c = fires(dirty), fires(clean)
    return {"dirty_fires": d, "clean_quiet": not c, "ok": d and not c}


def _test_text(cls: str) -> str:
    name = re.sub(r"[^a-z0-9]+", "_", cls.lower()).strip("_")
    return f'''import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[0] / "hooks"))
from core import learn

HERE = Path(__file__).resolve().parent


class TestLesson_{name}(unittest.TestCase):
    def test_detector_fires_on_dirty_and_stays_quiet_on_clean(self) -> None:
        dirty = json.loads((HERE / "fixture_dirty.json").read_text(encoding="utf-8"))
        clean = json.loads((HERE / "fixture_clean.json").read_text(encoding="utf-8"))
        self.assertEqual(learn.reproduce({cls!r}, dirty, clean)["ok"], True)
'''


def propose(d: Path) -> list[dict[str, Any]]:
    """Write reviewable candidates for promoted lessons under <store>/proposals. Returns a summary."""
    out = []
    for les in lesson_candidates(observations(d)):
        if not les["promoted"]:
            continue
        fx = _fixture_for(les["cls"], les["meta"])
        pdir = d / "proposals" / les["id"]
        private_dir(pdir)
        info = {"id": les["id"], "cls": les["cls"], "statement": lesson_statement(les["cls"], les["meta"]),
                "evidence": les["evidence"], "status": "proposed", "auto_applied": False}
        if fx:
            dirty, clean = fx
            private_write(pdir / "fixture_dirty.json", json.dumps(dirty, indent=2) + "\n")
            private_write(pdir / "fixture_clean.json", json.dumps(clean, indent=2) + "\n")
            private_write(pdir / "test_candidate.py.txt", _test_text(les["cls"]))
            hook = {"event": "PreToolUse", "when": "gh pr merge|gh pr ready" if les["cls"].startswith("review.") else les["cls"].split(":")[1],
                    "detector": les["cls"], "decision": "warn", "fix": info["statement"]}
            private_write(pdir / "hook_candidate.json", json.dumps(hook, indent=2) + "\n")
            info["reproduce"] = f"pawlearn reproduce {les['id']}"
            info["repro"] = reproduce(les["cls"], dirty, clean)
        else:
            info["reproduce"] = None
            info["note"] = "no built-in detector for this class: lesson text only, needs a hand-written check"
        private_write(pdir / "proposal.json", json.dumps(info, indent=2) + "\n")
        out.append(info)
    return out


def reproduce_proposal(d: Path, lesson_id: str) -> dict[str, Any]:
    pdir = d / "proposals" / lesson_id
    info = json.loads((pdir / "proposal.json").read_text(encoding="utf-8"))
    dirty = json.loads((pdir / "fixture_dirty.json").read_text(encoding="utf-8"))
    clean = json.loads((pdir / "fixture_clean.json").read_text(encoding="utf-8"))
    return reproduce(info["cls"], dirty, clean)


# ---------------------------------------------------------------- workflows -> SKILL.md drafts


def _norm_seq(seq: Iterable[str]) -> list[str]:
    out: list[str] = []
    for s in seq:
        if s and (not out or out[-1] != s):
            out.append(s)
    return out


def skill_drafts(d: Path, skill_dirs: list[Path], min_sessions: int = 2, min_steps: int = 3) -> list[dict[str, Any]]:
    groups: dict[str, dict[str, Any]] = {}
    for r in observations(d):
        if r.get("kind") != "success" or r.get("trust") != "verified":
            continue
        seq = _norm_seq(r.get("meta", {}).get("steps") or [])
        if len(seq) < min_steps:
            continue
        key = "|".join(seq)
        g = groups.setdefault(key, {"steps": seq, "sessions": set()})
        g["sessions"].add(r["session"])
    existing = []
    for sd in skill_dirs:
        for p in sorted(Path(sd).glob("*/SKILL.md")):
            try:
                existing.append((p.parent.name, p.read_text(encoding="utf-8").lower()))
            except OSError:
                continue
    out = []
    for key, g in sorted(groups.items()):
        steps, n = g["steps"], len(g["sessions"])
        slug = "workflow-" + _h(key, 6)
        dup = None
        for name, text in existing:
            covered = sum(1 for s in steps if s.split()[-1].lower() in text)
            if covered / len(steps) >= 0.75:
                dup = name
                break
        item = {"slug": slug, "steps": steps, "sessions": n}
        if n < min_sessions:
            item["status"] = "rejected: one-off (single session)"
        elif dup:
            item["status"] = f"rejected: duplicate of existing skill {dup}"
        else:
            item["status"] = "draft"
            sdir = d / "proposals" / "skills" / slug
            private_dir(sdir)
            body = "\n".join(f"{i}. Run `{s}` and confirm it succeeds before the next step." for i, s in enumerate(steps, 1))
            private_write(sdir / "SKILL.md", 
                f"---\nname: {slug}\ndescription: Use when repeating the corroborated sequence {steps[0]} -> {steps[-1]}. Draft, rename before review.\n---\n"
                f"<!-- DRAFT from {n} independent successful sessions; not installed; review before adding to skills/ and packs.json -->\n"
                f"# {slug}\n{body}\n\n**Reply:** each step's command and result, and the first step that failed if any.\n")
            item["path"] = str(sdir / "SKILL.md")
        out.append(item)
    return out


# ---------------------------------------------------------------- review, export, import

_HOME = "|".join("/" + w + "/" for w in ("home", "Users"))
_LEAK = re.compile(r"(" + _HOME + r"|[A-Za-z]:[\\/]|\b(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+|\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|@[\w-]+\.\w+|gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|session[_-]?id)", re.I)


def lessons_file(d: Path) -> Path:
    return d / "lessons.json"


def load_lessons(d: Path) -> dict[str, Any]:
    try:
        data = json.loads(lessons_file(d).read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_lessons(d: Path, data: dict[str, Any]) -> None:
    private_write(lessons_file(d), json.dumps(data, indent=2, sort_keys=True) + "\n")


def review(d: Path, lesson_id: str, accept: bool, scope: str = "repo") -> dict[str, Any]:
    """Owner review. Local lessons come from proposals; imported ones from the inbox."""
    data = load_lessons(d)
    les = data.get(lesson_id)
    if les is None:
        p = d / "proposals" / lesson_id / "proposal.json"
        if not p.is_file():
            raise KeyError(lesson_id)
        info = json.loads(p.read_text(encoding="utf-8"))
        les = {"id": lesson_id, "cls": info["cls"], "statement": info["statement"], "scope": scope,
               "provenance": {"origin": "local", "verified_sessions": info["evidence"]["verified_sessions"],
                              "owner_signals": info["evidence"]["owner_signals"]}}
    les["status"] = "accepted" if accept else "rejected"
    les["reviewed_at"] = time.strftime("%Y-%m-%d", time.gmtime())
    data[lesson_id] = les
    save_lessons(d, data)
    return les


def accepted_classes(d: Path) -> set[str]:
    return {v["cls"] for v in load_lessons(d).values() if isinstance(v, dict) and v.get("status") == "accepted"}


def export_lesson(d: Path, lesson_id: str, origin_repo: str = "") -> dict[str, Any]:
    les = load_lessons(d).get(lesson_id)
    if not les or les.get("status") != "accepted":
        raise PermissionError(f"{lesson_id}: only owner-accepted lessons can be exported")
    if les.get("provenance", {}).get("origin") not in (None, "local"):
        raise PermissionError(f"{lesson_id}: imported lessons are not re-exported")
    bundle = {
        "format": FORMAT,
        "lesson": {"id": les["id"], "cls": les["cls"], "statement": les["statement"], "scope": les.get("scope", "repo")},
        "provenance": {
            "origin": "repo:" + _h("origin:" + origin_repo, 10),
            "verified_sessions": int(les["provenance"].get("verified_sessions", 0)),
            "owner_signals": int(les["provenance"].get("owner_signals", 0)),
            "accepted_at": les.get("reviewed_at", ""),
        },
    }
    text = json.dumps(bundle, sort_keys=True)
    if not _CLS_OK.fullmatch(les["cls"]) or _LEAK.search(text) or _TOKENISH.search(text):
        raise ValueError("bundle would carry a path, host, address or secret-like token; refusing to export")
    return bundle


_ALLOWED_SCOPES = ("repo", "org", "global")
_CLS_OK = re.compile(r"review\.[a-z-]{1,40}|owner:[0-9a-f]{8}|cmd:[a-z][a-z0-9_.-]{0,30}(?: [a-z][a-z0-9_.-]{0,30}){0,2}:[a-z-]{1,24}")
_TOKENISH = re.compile(r"(?:sk_|rk_|pk_)(?:live|test)_|glpat-|xox[abpr]-|[A-Za-z0-9_-]{32,}")
_PROV_TYPES = {"origin": re.compile(r"repo:[0-9a-f]{10}"), "accepted_at": re.compile(r"\d{4}-\d{2}-\d{2}")}


def import_bundle(d: Path, bundle: Any) -> dict[str, Any]:
    """Validate a lesson bundle as data and park it in the inbox as unreviewed. Never activates it."""
    if not isinstance(bundle, dict) or bundle.get("format") != FORMAT or set(bundle) != {"format", "lesson", "provenance"}:
        raise ValueError("not a pawstack lesson bundle")
    les, prov = bundle["lesson"], bundle["provenance"]
    if not isinstance(les, dict) or set(les) != {"id", "cls", "statement", "scope"}:
        raise ValueError("unexpected lesson fields")
    if not isinstance(prov, dict) or set(prov) != {"origin", "verified_sessions", "owner_signals", "accepted_at"}:
        raise ValueError("unexpected provenance fields")
    if not re.fullmatch(r"L-[0-9a-f]{8}", str(les["id"])) or les["scope"] not in _ALLOWED_SCOPES:
        raise ValueError("bad id or scope")
    if not isinstance(les["cls"], str) or not _CLS_OK.fullmatch(les["cls"]):
        raise ValueError("unknown lesson class")
    for k, rx in _PROV_TYPES.items():
        if not isinstance(prov[k], str) or not rx.fullmatch(prov[k]):
            raise ValueError(f"bad provenance {k}")
    for k in ("verified_sessions", "owner_signals"):
        if type(prov[k]) is not int or not 0 <= prov[k] <= 10000:
            raise ValueError(f"bad provenance {k}")
    stmt = str(les["statement"])
    if len(stmt) > 400 or _LEAK.search(stmt) or _TOKENISH.search(stmt):
        raise ValueError("statement too long or carries identifiers")
    data = load_lessons(d)
    if data.get(les["id"], {}).get("status") == "accepted":
        return data[les["id"]]
    entry = {"id": les["id"], "cls": les["cls"], "statement": stmt, "scope": les["scope"],
             "provenance": dict(prov), "status": "unreviewed"}
    data[les["id"]] = entry
    save_lessons(d, data)
    return entry
