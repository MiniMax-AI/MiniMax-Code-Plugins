#!/usr/bin/env python3
"""licence_scan.py - flag copyleft audio code linked or imported into an MIT/permissive project (Python 3.10+, stdlib only).

  licence_scan.py PROJECT_DIR [--allow NAME=REASON ...] [--json OUT]

ERROR  a copyleft library is imported, linked, vendored or declared as a dependency of the shipped code:
       Python imports and requirement/pyproject lines (pedalboard, matchering), JUCE in CMake, includes or
       a vendored JUCE/ folder, git submodules pointing at JUCE, pluginval, LMMS or Ardour.
INFO   the same tools invoked as separate programs (CI workflows, shell scripts, subprocess calls): allowed.

--allow NAME=REASON accepts one finding family for a recorded reason (for example
`--allow juce="owner holds a JUCE commercial licence"`); the reason is printed with the result.
Skips .git, node_modules, build and dist folders and files over 2 MB. Exit status: 0 no errors, 1 errors, 2 usage error.
This is a guard, not legal advice: it knows only the families listed in RULES.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

SKIP_DIRS = {".git", "node_modules", "build", "dist", ".venv", "venv", "__pycache__", "target", ".cache"}
MAX_BYTES = 2_000_000
TEXT_SUFFIXES = {".py", ".txt", ".toml", ".cfg", ".cmake", ".c", ".cc", ".cpp", ".cxx", ".h", ".hpp", ".hh", ".mm", ".m",
                 ".yml", ".yaml", ".sh", ".ps1", ".bat", ".json", ".in", ""}

# family -> licence, source URL, linked/imported patterns (ERROR) by file kind
RULES = {
    "juce": {"licence": "AGPL-3.0 or commercial JUCE licence", "url": "https://github.com/juce-framework/JUCE/blob/master/LICENSE.md",
             "cmake": [r"\bjuce_add_(plugin|gui_app|console_app)\b", r"find_package\s*\(\s*JUCE\b", r"add_subdirectory\s*\([^)]*JUCE",
                       r"FetchContent_Declare\s*\(\s*juce\b", r"GIT_REPOSITORY\s+\S*juce-framework/JUCE"],
             "source": [r"#\s*include\s*[<\"](JuceHeader\.h|juce_[a-z_]+/juce_[a-z_]+\.h)"],
             "submodule": [r"juce-framework/JUCE"]},
    "pedalboard": {"licence": "GPL-3.0", "url": "https://github.com/spotify/pedalboard",
                   "python": [r"^\s*(import\s+pedalboard\b|from\s+pedalboard\b)"],
                   "requirement": [r"^\s*pedalboard\b"]},
    "matchering": {"licence": "GPL-3.0", "url": "https://github.com/sergree/matchering",
                   "python": [r"^\s*(import\s+matchering\b|from\s+matchering\b)"],
                   "requirement": [r"^\s*matchering\b"]},
    "pluginval": {"licence": "GPL-3.0", "url": "https://github.com/Tracktion/pluginval",
                  "submodule": [r"Tracktion/pluginval"], "cmake": [r"add_subdirectory\s*\([^)]*pluginval"]},
    "lmms": {"licence": "GPL-2.0", "url": "https://github.com/LMMS/lmms",
             "submodule": [r"LMMS/lmms"], "cmake": [r"add_subdirectory\s*\([^)]*lmms"]},
    "ardour": {"licence": "GPL-2.0", "url": "https://github.com/Ardour/ardour",
               "submodule": [r"Ardour/ardour"]},
}
# invoked as a separate program: fine, reported for the record
INVOKE = {name: re.compile(rf"\b{name}\b", re.I) for name in ("pluginval", "matchering", "lmms", "ardour")}


def kind_of(path: Path) -> str | None:
    name = path.name.lower()
    if name == ".gitmodules":
        return "submodule"
    if name == "cmakelists.txt" or path.suffix.lower() == ".cmake":
        return "cmake"
    if name.startswith("requirements") and name.endswith(".txt") or name in ("pyproject.toml", "setup.cfg", "setup.py", "pipfile"):
        return "requirement"
    if path.suffix.lower() == ".py":
        return "python"
    if path.suffix.lower() in {".c", ".cc", ".cpp", ".cxx", ".h", ".hpp", ".hh", ".mm", ".m"}:
        return "source"
    if path.suffix.lower() in {".yml", ".yaml", ".sh", ".ps1", ".bat"}:
        return "script"
    return None


def walk(root: Path):
    """Yield (relative path, file) pairs; a vendored JUCE folder is yielded once as (path, None) and not entered."""
    for dirpath, dirnames, filenames in os.walk(root):
        here = Path(dirpath)
        keep = []
        for d in sorted(dirnames):
            full = here / d
            if d in SKIP_DIRS or full.is_symlink():
                continue
            if d == "JUCE" and (full / "modules").is_dir():
                yield full.relative_to(root), None
                continue
            keep.append(d)
        dirnames[:] = keep
        for f in sorted(filenames):
            full = here / f
            if full.is_symlink():
                continue
            if full.suffix.lower() in TEXT_SUFFIXES or f.lower() in (".gitmodules", "pipfile"):
                yield full.relative_to(root), full


def scan(root: Path, allowed: dict[str, str]) -> dict:
    errors, infos = [], []
    for rel, p in walk(root):
        if p is None:
            errors.append({"family": "juce", "where": str(rel), "line": 0, "text": "vendored JUCE/ folder"})
            continue
        kind = kind_of(p)
        if kind is None:
            continue
        try:
            if p.stat().st_size > MAX_BYTES:
                continue
            lines = p.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for no, line in enumerate(lines, 1):
            hit = False
            for family, rule in RULES.items():
                if kind == "requirement" and p.name.lower() in ("pyproject.toml", "setup.cfg", "setup.py"):
                    pats = [r"[\"'\s=]" + re.escape(family) + r"\s*([<>=!~;\[\"',]|$)"] if "requirement" in rule else []
                else:
                    pats = rule.get(kind, [])
                if any(re.search(pat, line, re.I | re.M) for pat in pats):
                    errors.append({"family": family, "where": str(rel), "line": no, "text": line.strip()[:160]})
                    hit = True
            if not hit and kind in ("script", "python"):
                for family, rx in INVOKE.items():
                    if rx.search(line) and (kind == "script" or re.search(r"subprocess|Popen|os\.system|shutil\.which", line)):
                        infos.append({"family": family, "where": str(rel), "line": no, "text": line.strip()[:160]})
    blocking = [e for e in errors if e["family"] not in allowed]
    accepted = [dict(e, reason=allowed[e["family"]]) for e in errors if e["family"] in allowed]
    return {"root": str(root), "errors": blocking, "accepted": accepted, "invoked": infos, "ok": not blocking}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0], formatter_class=argparse.RawDescriptionHelpFormatter,
                                epilog=__doc__.split("\n", 1)[1])
    p.add_argument("project")
    p.add_argument("--allow", action="append", default=[], help="NAME=REASON, for an owner-approved exception")
    p.add_argument("--json")
    a = p.parse_args(argv)
    root = Path(a.project)
    if not root.is_dir():
        print(f"ERROR: {root} is not a directory", file=sys.stderr)
        return 2
    allowed = {}
    for item in a.allow:
        name, _, reason = item.partition("=")
        if name not in RULES or len(reason.strip()) < 10:
            print(f"ERROR: --allow {item!r}: use NAME=REASON with NAME in {sorted(RULES)} and a reason of 10+ characters", file=sys.stderr)
            return 2
        allowed[name] = reason.strip()
    res = scan(root, allowed)
    for e in res["errors"]:
        r = RULES[e["family"]]
        print(f"ERROR: {e['where']}:{e['line']}: {e['family']} ({r['licence']}, {r['url']}) is linked, imported or vendored: {e['text']}")
        print("       fix: drop it from shipped code and run it as a separate, user-installed program, or record an owner-approved --allow")
    for e in res["accepted"]:
        print(f"ACCEPTED: {e['where']}:{e['line']}: {e['family']}: {e['reason']}")
    for e in res["invoked"]:
        print(f"INFO: {e['where']}:{e['line']}: {e['family']} run as a separate program (allowed): {e['text']}")
    print(f"{len(res['errors'])} errors, {len(res['accepted'])} accepted, {len(res['invoked'])} external invocations")
    if a.json:
        Path(a.json).write_text(json.dumps(res, indent=2) + "\n", encoding="utf-8")
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
