"""E27 repo rules-file lint: dead paths/commands, duplicates, budget, leaks, markers; new-vs-old split."""

from __future__ import annotations

from dataclasses import dataclass
import json
import os
from pathlib import Path
import posixpath
import re
import subprocess

from .guard_privacy import DEFAULT_CODE_LEAK_PATTERNS, find_leak, load_terms, load_wrong_names
from .shell_parse import default_branch, git_run

RULES_BASENAMES = frozenset({"agents.md", "claude.md", "gemini.md"})
TARGET_BYTES = 4_000
CAP_BYTES = 8_000
MARK_START = "<!-- PAWSTACK:START -->"
MARK_END = "<!-- PAWSTACK:END -->"
KEEP = "<!-- keep -->"
_SKIP_DIRS = ("dist/", "node_modules/", ".git/")
_SPAN = re.compile(r"`([^`\n]+)`")
_FENCE = re.compile(r"^\s*(```|~~~)")
_PATH_BAD = re.compile(r"[\s<>{}*$?|()\[\]=,;'\"]")
_PATH_TAIL = re.compile(r"(?::\d+(?:-\d+)?|#.*)$")
_PY = re.compile(r"^(?:python3?|py)\s+(?:-[A-Za-z]+\s+)*([^\s-][^\s]*\.py)\b")
_RUN = re.compile(r"^(?:npm|pnpm|yarn|bun)\s+run\s+([\w:.@/-]+)")
_MAKE = re.compile(r"^make\s+(\S+)")
_MAKEFILES = ("GNUmakefile", "makefile", "Makefile")
_LEGAL = re.compile(r"(?:Copyright\s*\(c\)|Adapted (?:in part )?from|SPDX-License-Identifier)", re.IGNORECASE)
_HUNK = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@")


@dataclass(frozen=True)
class Finding:
    rule: str
    path: str
    line: int
    message: str
    fail: bool = False
    targets: tuple[str, ...] = ()

    def format(self) -> str:
        return f"{self.path}:{self.line} [{self.rule}] {self.message}"


def rules_files(top: str) -> list[str]:
    listed = git_run(top, "ls-files", "-co", "--exclude-standard")
    names = listed.splitlines() if listed is not None else os.listdir(top)
    out = []
    for rel in names:
        rel = rel.strip().replace("\\", "/")
        if rel and rel.rsplit("/", 1)[-1].lower() in RULES_BASENAMES and not rel.startswith(_SKIP_DIRS):
            out.append(rel)
    return sorted(set(out))


def _norm(line: str) -> str:
    s = re.sub(r"[`*_>#\-\[\]]", " ", line.lower())
    return " ".join(s.split())


def _scan_markers(lines: list[str]) -> tuple[list[int], list[int], bool]:
    """Marker lines (a marker alone on its line, outside fences) and whether a stray marker sits elsewhere."""
    starts: list[int] = []
    ends: list[int] = []
    stray = False
    in_fence = False
    for i, line in enumerate(lines):
        if _FENCE.match(line):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        s = line.strip()
        if s == MARK_START:
            starts.append(i)
        elif s == MARK_END:
            ends.append(i)
        else:
            bare = _SPAN.sub("", line)
            stray = stray or MARK_START in bare or MARK_END in bare
    return starts, ends, stray


_LINE = re.compile(r"[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$")


def _lines_keepends(text: str) -> list[str]:
    """Lines with their original endings, so byte counts match the file (CRLF, no final newline)."""
    return _LINE.findall(text)


def _lines(text: str) -> list[str]:
    return [line.rstrip("\r\n") for line in _lines_keepends(text)]


def markers_ok(text: str) -> bool:
    starts, ends, stray = _scan_markers(_lines(text))
    if stray:
        return False
    return (not starts and not ends) or (len(starts) == 1 and len(ends) == 1 and starts[0] < ends[0])


def _block(text: str) -> tuple[int, int] | None:
    starts, ends, _ = _scan_markers(_lines(text))
    return (starts[0], ends[0]) if markers_ok(text) and starts else None


def _outside_lines(text: str) -> tuple[list[tuple[int, str]], list[str]]:
    lines = _lines(text)
    starts, ends, _ = _scan_markers(lines)
    block = (starts[0], ends[0]) if markers_ok(text) and starts else None
    outside: list[tuple[int, str]] = []
    inside: list[str] = []
    for i, line in enumerate(lines):
        if block and block[0] <= i <= block[1]:
            if block[0] < i < block[1]:
                inside.append(line)
            continue
        outside.append((i + 1, line))
    return outside, inside


def outside_bytes(text: str) -> int:
    """Bytes outside the PAWSTACK block, counted from the original line endings."""
    block = _block(text)
    return sum(
        len(line.encode("utf-8", errors="surrogateescape"))
        for i, line in enumerate(_lines_keepends(text))
        if not (block and block[0] <= i <= block[1])
    )


def _git_text(top: str, *args: str) -> str | None:
    """Raw git output decoded without newline translation or stripping (for byte-exact reads)."""
    kwargs: dict[str, object] = {}
    if os.name == "nt":
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        res = subprocess.run(
            ["git", *args], cwd=top, capture_output=True, timeout=8, stdin=subprocess.DEVNULL,
            env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}, **kwargs,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return res.stdout.decode("utf-8", errors="replace") if res.returncode == 0 else None


def _rel(root: Path, p: Path) -> str:
    try:
        return posixpath.normpath(os.path.relpath(p, root).replace("\\", "/"))
    except ValueError:
        return str(p)


class _Repo:
    """Per-run repo facts, each read once so git spawns stay constant however many tokens a file has."""

    def __init__(self, top: str, base: str | None = None, staged: bool = False) -> None:
        self.top = top
        self.root = Path(top)
        self.base = base
        self.staged = staged
        self._index: tuple[frozenset[str], frozenset[str]] | None = None
        self._head_dirs: frozenset[str] | None = None
        self._base_dirs: frozenset[str] | None = None
        self._resolved: tuple[str, str] | None = None

    def resolve(self) -> tuple[str, str]:
        if self._resolved is None:
            self._resolved = resolve_base(self.top, self.base)
        return self._resolved

    def head_dirs(self) -> frozenset[str]:
        if self._head_dirs is None:
            self._head_dirs = frozenset((git_run(self.top, "ls-tree", "-r", "-d", "--name-only", "HEAD") or "").split())
        return self._head_dirs

    def base_dirs(self) -> frozenset[str]:
        """Directories at the merge-base, so a path whose directory the branch moved away is still checked."""
        if self._base_dirs is None:
            mb, note = self.resolve()
            out = "" if note else (git_run(self.top, "ls-tree", "-r", "-d", "--name-only", mb) or "")
            self._base_dirs = frozenset(out.split())
        return self._base_dirs

    def index(self) -> tuple[frozenset[str], frozenset[str]]:
        """(files, dirs) in the index, read once per run."""
        if self._index is None:
            files = frozenset(f for f in (git_run(self.top, "ls-files", "-z") or "").split("\0") if f)
            dirs = {posixpath.dirname(f) for f in files}
            for d in list(dirs):
                while d:
                    dirs.add(d)
                    d = posixpath.dirname(d)
            self._index = (files, frozenset(dirs))
        return self._index

    def exists(self, rel: str, kind: str = "any") -> bool:
        """Does `rel` exist in the snapshot being linted (index when staged, else the worktree)?"""
        rel = posixpath.normpath(rel)
        if rel.startswith(".."):
            return (self.root / rel).exists()
        if self.staged:
            files, dirs = self.index()
            return (rel in files) if kind == "file" else (rel in files or rel in dirs)
        p = self.root / rel
        return p.is_file() if kind == "file" else p.exists()

    def read(self, rel: str) -> str | None:
        if self.staged:
            return _git_text(self.top, "show", f":{rel}")
        try:
            return (self.root / rel).read_text(encoding="utf-8", errors="replace")
        except OSError:
            return None

    def known_dir(self, rel: str) -> bool:
        return rel in self.head_dirs() or rel in self.base_dirs()

    def ignored(self, paths: list[str]) -> set[str]:
        if not paths:
            return set()
        kwargs: dict[str, object] = {}
        if os.name == "nt":
            kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            res = subprocess.run(
                ["git", "check-ignore", "--no-index", "--stdin"],
                cwd=self.top, input="\n".join(paths) + "\n", capture_output=True, text=True,
                encoding="utf-8", errors="replace", timeout=8, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}, **kwargs,
            )
        except (OSError, subprocess.SubprocessError):
            return set()
        return set(res.stdout.splitlines()) if res.returncode in (0, 1) else set()


def _path_candidate(tok: str, repo: _Repo, here: Path) -> str | None:
    tok = _PATH_TAIL.sub("", tok.strip())
    if "/" not in tok or _PATH_BAD.search(tok) or tok.startswith(("/", "~", "-", "@", "http:", "https:", "git@")):
        return None
    rel = tok[2:] if tok.startswith("./") else tok
    first = rel.split("/", 1)[0]
    if not tok.startswith("./") and not ((repo.root / first).is_dir() or (here / first).is_dir() or repo.known_dir(first) or repo.known_dir(_rel(repo.root, here / first))):
        return None
    return rel.rstrip("/")


def _manifest(here: Path, repo: _Repo, names: tuple[str, ...]) -> Path | None:
    for d in (here, repo.root):
        for n in names:
            if repo.exists(_rel(repo.root, d / n), "file"):
                return d / n
    return None


def _npm_scripts_text(text: str) -> set[str]:
    try:
        scripts = json.loads(text).get("scripts") or {}
    except (ValueError, AttributeError):
        return set()
    return set(scripts) if isinstance(scripts, dict) else set()


def _make_targets_text(text: str) -> set[str]:
    return set(re.findall(r"^([\w.-]+)\s*:(?!=)", text, re.MULTILINE))


def _command_finding(cmd: str, repo: _Repo, here: Path) -> tuple[str, str, tuple[str, ...]] | None:
    """Return (rule, message, targets) for a checkable command that is dead or could not be checked."""
    root = repo.root
    cmd = cmd.strip().lstrip("$ ").strip()
    m = _PY.match(cmd)
    if m:
        script = m.group(1).removeprefix("./")
        if re.search(r"[<>{}$\"']", script) or repo.exists(_rel(root, root / script), "file") or repo.exists(_rel(root, here / script), "file"):
            return None
        return "E27:agents-md-dead-command", f"`{cmd}` runs `{script}`, which does not exist; update or delete the line.", (_rel(root, root / script), _rel(root, here / script))
    m = _RUN.match(cmd)
    if m:
        man = _manifest(here, repo, ("package.json",))
        if man is None:
            return None
        mrel = _rel(root, man)
        text = repo.read(mrel)
        if text is None:
            return "E27:agents-md-unreadable", f"`{cmd}` not checked: {mrel} could not be read.", ()
        if m.group(1) in _npm_scripts_text(text):
            return None
        return "E27:agents-md-dead-command", f"`{cmd}`: no script `{m.group(1)}` in {mrel}; update or delete the line.", (f"npm:{mrel}:{m.group(1)}",)
    m = _MAKE.match(cmd)
    if m and not m.group(1).startswith("-"):
        man = _manifest(here, repo, _MAKEFILES)
        if man is None:
            return None
        mrel = _rel(root, man)
        text = repo.read(mrel)
        if text is None:
            return "E27:agents-md-unreadable", f"`{cmd}` not checked: {mrel} could not be read.", ()
        if m.group(1) in _make_targets_text(text):
            return None
        return "E27:agents-md-dead-command", f"`{cmd}`: no make target `{m.group(1)}` in {mrel}; update or delete the line.", (f"make:{mrel}:{m.group(1)}",)
    return None


def lint_text(top: str, rel: str, text: str, reference: str = "", repo: _Repo | None = None) -> list[Finding]:
    repo = repo or _Repo(top)
    root = repo.root
    here = (root / rel).parent
    outside, inside = _outside_lines(text)
    found: list[Finding] = []

    if not markers_ok(text):
        starts, ends, _ = _scan_markers(_lines(text))
        found.append(Finding("E27:agents-md-markers", rel, 1, f"malformed PAWSTACK markers ({len(starts)} start, {len(ends)} end on their own lines, or a marker inside other text); repair so exactly one pair remains, each alone on its line.", True))

    size = outside_bytes(text)
    if size > TARGET_BYTES:
        over = size > CAP_BYTES
        found.append(
            Finding(
                "E27:agents-md-budget", rel, 1,
                f"{size} B outside the pawstack block ({'over the' if over else 'over the target, under the'} {CAP_BYTES} B cap; target {TARGET_BYTES} B). Delete or tighten lines, or move detail into a skill or check.",
                over,
            )
        )

    seen = {_norm(line) for line in inside + reference.splitlines() if len(_norm(line)) >= 20}
    custom = load_terms(top) + load_wrong_names(top)
    paths: list[tuple[int, str, tuple[str, ...]]] = []
    in_fence = False
    for no, line in enumerate(_lines(text), 1):
        leak = find_leak(line, DEFAULT_CODE_LEAK_PATTERNS) or (None if _LEGAL.search(line) else find_leak(line, custom))
        if leak:
            found.append(Finding("E27:agents-md-leak", rel, no, f"{leak['name']}; remove it, the file may be public.", True))
    for no, line in outside:
        if _FENCE.match(line):
            in_fence = not in_fence
            continue
        if KEEP in line:
            continue
        key = _norm(line)
        if len(key) >= 20:
            if key in seen:
                found.append(Finding("E27:agents-md-duplicate", rel, no, "repeats an earlier line or the installed pawstack rules; delete it."))
            seen.add(key)
        spans = [line.strip()] if in_fence else _SPAN.findall(line)
        for span in spans:
            cmd = _command_finding(span, repo, here)
            if cmd:
                found.append(Finding(cmd[0], rel, no, cmd[1], targets=cmd[2]))
                continue
            if in_fence or " " in span.strip():
                continue
            cand = _path_candidate(span, repo, here)
            if cand and not (repo.exists(_rel(root, root / cand)) or repo.exists(_rel(root, here / cand))):
                paths.append((no, cand, (_rel(root, root / cand), _rel(root, here / cand))))
    ignored = repo.ignored(sorted({t for _, _, ts in paths for t in ts}))
    for no, cand, ts in paths:
        if not any(t in ignored for t in ts):
            found.append(Finding("E27:agents-md-dead-path", rel, no, f"`{cand}` does not exist; update or delete the line.", targets=ts))
    return found


def lint_file(top: str, rel: str, reference: str = "") -> list[Finding]:
    return lint_text(top, rel, (Path(top) / rel).read_bytes().decode("utf-8", errors="replace"), reference)


def lint_repo(top: str, staged: bool = False, base: str | None = None, repo: _Repo | None = None) -> list[Finding]:
    """Lint every rules file; `staged=True` lints the index copy (pre-commit), else the worktree."""
    ref_file = os.environ.get("PAWSTACK_RULES_FILE", "")
    reference = ""
    if ref_file and Path(ref_file).is_file():
        reference = Path(ref_file).read_text(encoding="utf-8", errors="replace")
    repo = repo or _Repo(top, base, staged)
    out: list[Finding] = []
    for rel in rules_files(top):
        if staged:
            text = _git_text(top, "show", f":{rel}")
            if text is None:
                continue
        else:
            p = Path(top) / rel
            if not p.is_file():
                continue
            try:
                text = p.read_bytes().decode("utf-8", errors="replace")
            except OSError:
                out.append(Finding("E27:agents-md-unreadable", rel, 1, "could not be read, so it was not linted."))
                continue
        out.extend(lint_text(top, rel, text, reference, repo))
    return out


def resolve_base(top: str, base: str | None = None) -> tuple[str, str]:
    """Return (merge-base sha or HEAD, note). The note is non-empty when no real base was found."""
    if base is None:
        d = default_branch(top)
        if d:
            base = f"origin/{d}"
        else:
            for b in ("main", "master"):
                if git_run(top, "rev-parse", "--verify", "--quiet", f"refs/heads/{b}") is not None:
                    base = b
                    break
    if base is None:
        return "HEAD", "[E27:agents-md] no base branch found (no origin/HEAD, main or master); compared against HEAD, so only uncommitted changes count as new. Pass --base <ref>."
    mb = (git_run(top, "merge-base", "HEAD", base) or "").strip()
    if not mb:
        return "HEAD", f"[E27:agents-md] no merge-base with `{base}`; compared against HEAD, so only uncommitted changes count as new."
    return mb, ""


def _changed_lines(top: str, base: str, base_rel: str, rel: str, staged: bool) -> set[int]:
    args = ["diff", "-U0", "-M", "--no-color", "--no-ext-diff"] + (["--cached"] if staged else []) + [base, "--"]
    args += [base_rel, rel] if base_rel != rel else [rel]
    lines: set[int] = set()
    for h in (git_run(top, *args) or "").splitlines():
        m = _HUNK.match(h)
        if m:
            start, count = int(m.group(1)), int(m.group(2) if m.group(2) is not None else 1)
            lines.update(range(start, start + count))
    return lines


def split_new(
    top: str,
    findings: list[Finding],
    base: str | None = None,
    staged: bool = False,
    notes: list[str] | None = None,
    repo: _Repo | None = None,
) -> tuple[list[Finding], list[Finding]]:
    """Split findings into (introduced by the branch or uncommitted work, already there at the merge-base).

    Anything that cannot be read at the base counts as old: the gate never blames a branch on a guess.
    """
    if not findings:
        return [], []
    mb, note = repo.resolve() if repo is not None else resolve_base(top, base)
    if note and notes is not None:
        notes.append(note)
    status = git_run(top, *(["diff", "--name-status", "-M", "--no-color"] + (["--cached"] if staged else []) + [mb])) or ""
    removed: set[str] = set()
    renamed_from: dict[str, str] = {}
    for row in status.splitlines():
        parts = row.split("\t")
        if len(parts) >= 2 and parts[0].startswith(("D", "R")):
            removed.add(parts[1])
        if len(parts) >= 3 and parts[0].startswith("R"):
            renamed_from[parts[2]] = parts[1]

    base_rel: dict[str, str | None] = {}
    lines_cache: dict[str, set[int] | None] = {}
    show_cache: dict[str, str | None] = {}

    def show(path: str) -> str | None:
        if path not in show_cache:
            show_cache[path] = _git_text(top, "show", f"{mb}:{path}")
        return show_cache[path]

    def file_lines(rel: str) -> set[int] | None:
        if rel not in lines_cache:
            src: str | None = rel
            if git_run(top, "cat-file", "-e", f"{mb}:{rel}") is None:
                src = renamed_from.get(rel)
            base_rel[rel] = src
            lines_cache[rel] = None if src is None else _changed_lines(top, mb, src, rel, staged)
        return lines_cache[rel]

    new: list[Finding] = []
    old: list[Finding] = []
    for f in findings:
        lines = file_lines(f.path)
        src = base_rel.get(f.path)
        if lines is None:
            is_new = True
        elif f.rule in ("E27:agents-md-budget", "E27:agents-md-markers"):
            base_text = show(src or f.path)
            if base_text is None:
                is_new = False
            elif f.rule == "E27:agents-md-budget":
                is_new = outside_bytes(base_text) <= (CAP_BYTES if f.fail else TARGET_BYTES)
            else:
                is_new = markers_ok(base_text)
        else:
            is_new = f.line in lines
            for t in f.targets:
                if is_new:
                    break
                kind, _, rest = t.partition(":")
                if kind in ("npm", "make") and rest:
                    man, _, name = rest.partition(":")
                    base_man = man if git_run(top, "cat-file", "-e", f"{mb}:{man}") is not None else renamed_from.get(man)
                    if base_man is None:
                        is_new = True
                    else:
                        man_text = show(base_man)
                        if man_text is not None:
                            have = _npm_scripts_text(man_text) if kind == "npm" else _make_targets_text(man_text)
                            is_new = name in have
                else:
                    t = t.rstrip("/")
                    is_new = t in removed or any(r.startswith(t + "/") for r in removed)
        (new if is_new else old).append(f)
    return new, old


def lint_and_split(
    top: str, base: str | None = None, staged: bool = False, notes: list[str] | None = None
) -> tuple[list[Finding], list[Finding]]:
    """Lint and split with one base resolution, for the hooks and gates."""
    repo = _Repo(top, base, staged)
    return split_new(top, lint_repo(top, staged=staged, repo=repo), base=base, staged=staged, notes=notes, repo=repo)
