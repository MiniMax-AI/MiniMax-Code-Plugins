"""Instruction drift: contradictions, exceptions and duplicates across rule files.

Heuristic and evidence-based: two imperative lines are compared only when they normalise to the
same action key. Opposite polarity, same file and section, both unconditional -> contradiction.
A condition word (unless, except, only when, if, before, after, when) makes it an exception.
Same action in different files -> cross-scope (the more specific file wins; info only).
Stale paths/commands are E27's job (hooks/core/agents_md.py, pawstack#17); composed when present.
Limits: paraphrases with different verbs or objects are not matched; negation scope is per line.
"""

from __future__ import annotations

from pathlib import Path
import re
from typing import Any

RULE_GLOBS = ("AGENTS.md", "CLAUDE.md", "GEMINI.md", ".agents/rules/*.md", "**/AGENTS.md")
_SKIP = ("dist/", "node_modules/", ".git/")
_NEG = re.compile(r"\b(?:never|do not|don't|must not|should not|shouldn't|no longer|avoid)\b", re.I)
_POS = re.compile(r"\b(?:always|must|should|do|use|run)\b", re.I)
_COND = re.compile(r"\b(?:unless|except|only when|only if|if|when|before|after|until|without)\b", re.I)
_STOP = set("a an the to and or of for in on with your you any every all this that it its is be by from as at into via own".split())
_MODALS = re.compile(r"\b(?:never|always|must not|must|do not|don't|should not|shouldn't|should|avoid|no longer|please)\b", re.I)
_SYN = {"commit": "commit", "commits": "commit", "push": "push", "pushes": "push", "pushing": "push", "merge": "merge",
        "merging": "merge", "merges": "merge", "delete": "delete", "deleting": "delete", "remove": "delete", "removing": "delete",
        "edit": "edit", "editing": "edit", "modify": "edit", "change": "edit", "run": "run", "running": "run", "prs": "pr",
        "pull": "pull", "requests": "request", "tests": "test", "files": "file", "branches": "branch"}


def _files(top: Path) -> list[Path]:
    seen: dict[str, Path] = {}
    for g in RULE_GLOBS:
        for p in top.glob(g):
            rel = p.relative_to(top).as_posix()
            if p.is_file() and not any(rel.startswith(s) or f"/{s}" in rel for s in _SKIP):
                seen[rel] = p
    return [seen[k] for k in sorted(seen)]


def action_key(line: str) -> str:
    txt = _COND.split(line, maxsplit=1)[0] if _COND.search(line) else line
    txt = _MODALS.sub(" ", txt.lower())
    words = [_SYN.get(w, w) for w in re.findall(r"[a-z][a-z0-9_-]+", txt) if w not in _STOP]
    return " ".join(words[:8])


def parse_rules(path: Path, rel: str) -> list[dict[str, Any]]:
    out, section, fence = [], "", False
    for n, raw in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
        s = raw.strip()
        if s.startswith("```"):
            fence = not fence
            continue
        if fence or not s:
            continue
        if s.startswith("#"):
            section = s.lstrip("#").strip().lower()
            continue
        for sent in re.split(r"(?<=[.;])\s+", s.lstrip("-*0123456789. ")):
            neg, pos = bool(_NEG.search(sent)), bool(re.match(r"^\s*(?:always|must|use|run|do|commit|push|merge|delete|edit)\b", sent, re.I))
            if not (neg or pos or re.search(r"\b(?:always|must)\b", sent, re.I)):
                continue
            key = action_key(sent)
            if not key:
                continue
            out.append({"file": rel, "line": n, "section": section, "text": sent[:160], "key": key,
                        "polarity": "neg" if neg else "pos", "conditional": bool(_COND.search(sent))})
    return out


def analyse(top: str | Path) -> dict[str, Any]:
    root = Path(top)
    rules: list[dict[str, Any]] = []
    for p in _files(root):
        rules.extend(parse_rules(p, p.relative_to(root).as_posix()))
    findings: list[dict[str, Any]] = []
    by: dict[str, list[dict[str, Any]]] = {}
    for r in rules:
        by.setdefault(r["key"], []).append(r)
    for key, rs in sorted(by.items()):
        for i in range(len(rs)):
            for j in range(i + 1, len(rs)):
                a, b = rs[i], rs[j]
                where = f"{a['file']}:{a['line']} vs {b['file']}:{b['line']}"
                if a["file"] != b["file"]:
                    kind = "cross-scope"
                elif a["polarity"] != b["polarity"]:
                    kind = "exception" if (a["conditional"] or b["conditional"]) else (
                        "contradiction" if a["section"] == b["section"] else "section-conflict")
                else:
                    kind = "duplicate"
                findings.append({"kind": kind, "key": key, "where": where, "a": a["text"], "b": b["text"],
                                 "fail": kind == "contradiction"})
    e27 = None
    try:
        from core import agents_md
        e27 = [f.format() for f in agents_md.lint_repo(str(root))]
    except ImportError:
        e27 = None
    except Exception as exc:
        e27 = [f"E27 lint error: {type(exc).__name__}"]
    return {"rules_parsed": len(rules), "files": sorted({r["file"] for r in rules}), "findings": findings,
            "stale_references": e27 if e27 is not None else "E27 (pawstack#17) not on this tree: stale path/command check not run"}
