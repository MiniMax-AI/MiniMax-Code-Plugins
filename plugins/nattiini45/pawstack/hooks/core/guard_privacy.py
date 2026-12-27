"""E2/E16/E19 privacy, secrets, identity, forbidden paths, Python UTF-8, and forge text guards."""

from __future__ import annotations

import ast
from dataclasses import dataclass
import io
import os
from pathlib import Path
import re
import tokenize
from typing import Callable, Iterable, Mapping

from .shell_parse import (
    detect_shell,
    flag_value,
    gh_args,
    git_run,
    has_flag,
    heredoc_bodies,
    host_path,
    is_powershell,
    segments,
)
from .types import Verdict, allow, deny, strongest

MAX_STAGED_BYTES = 5 * 1024 * 1024  # 5 MB

# Local user paths: wrong in any repo file or forge text.
PATH_LEAK_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "Windows user path",
        re.compile(
            r"[A-Za-z]:[\\/]+Users[\\/]+(?!(?:runneradmin|runner|Public|Default|ContainerAdministrator|ContainerUser)\b)[A-Za-z0-9][^\\/\s\"'`<>]*",
            re.IGNORECASE,
        ),
    ),
    (
        "home directory path",
        re.compile(
            r"(?:^|[\s\"'`(=])/(?:home|Users)/(?!(?:runner|ubuntu|node|vscode|codespace|linuxbrew|Shared)/)[A-Za-z][^/\s\"'`<>]*/",
            re.MULTILINE,
        ),
    ),
]

SECRET_TOKEN_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("GitHub token", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b")),
    ("GitHub fine-grained PAT", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("OpenAI/Anthropic key", re.compile(r"\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b")),
    ("AWS access key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("private key block", re.compile(r"-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----")),
]

PRIVATE_IP_PATTERN = (
    "private IP address",
    re.compile(r"\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b"),
)

PERSONAL_EMAIL_PATTERN = (
    "personal email address",
    re.compile(
        r"\b(?!(?:no-?reply|git)@)[A-Za-z0-9._%+-]+@(?![A-Za-z0-9.-]*noreply)(?!example\.(?:com|org|invalid))[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b"
    ),
)

DEFAULT_FORGE_LEAK_PATTERNS = PATH_LEAK_PATTERNS + SECRET_TOKEN_PATTERNS + [PRIVATE_IP_PATTERN, PERSONAL_EMAIL_PATTERN]
DEFAULT_CODE_LEAK_PATTERNS = PATH_LEAK_PATTERNS + SECRET_TOKEN_PATTERNS + [PRIVATE_IP_PATTERN]

# Legal attribution files/lines exempt from personal-name / custom-term privacy scans (Z-A02).
_LEGAL_EXEMPT_BASENAMES = frozenset({"license", "licence", "third_party.md", "notice", "copying"})
_LEGAL_LINE = re.compile(r"(?:Copyright\s*\(c\)|Adapted in part from\s+pstack|Adapted from\s+gstack|SPDX-License-Identifier)", re.IGNORECASE)

_HUNK_NEW_START = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")


def parse_terms(text: str) -> list[tuple[str, re.Pattern[str]]]:
    """Parse `.pawstack/private-terms` lines; invalid regexes fail open per-line."""
    out: list[tuple[str, re.Pattern[str]]] = []
    for raw in re.split(r"\r?\n", text or ""):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        try:
            if line.startswith("re:"):
                out.append((f"term {line}", re.compile(line[3:], re.IGNORECASE)))
            else:
                out.append(("private term", re.compile(re.escape(line), re.IGNORECASE)))
        except re.error:
            # Never crash all rules on one malformed user regex.
            continue
    return out


def load_terms(cwd: str, env: Mapping[str, str] | None = None) -> list[tuple[str, re.Pattern[str]]]:
    env_map = env if env is not None else os.environ
    files = [
        Path(cwd or ".") / ".pawstack" / "private-terms",
        Path(env_map.get("PAWSTACK_TERMS_FILE") or (Path.home() / ".pawstack" / "private-terms")),
    ]
    terms: list[tuple[str, re.Pattern[str]]] = []
    for f in files:
        try:
            if f.is_file():
                terms.extend(parse_terms(f.read_text(encoding="utf-8", errors="replace")))
        except OSError:
            continue
    return terms


def load_wrong_names(cwd: str) -> list[tuple[str, re.Pattern[str]]]:
    f = Path(cwd or ".") / ".pawstack" / "wrong-names"
    out: list[tuple[str, re.Pattern[str]]] = []
    try:
        if f.is_file():
            for raw in f.read_text(encoding="utf-8", errors="replace").splitlines():
                line = raw.strip()
                if line and not line.startswith("#"):
                    out.append(("known misspelling", re.compile(r"\b" + re.escape(line) + r"\b")))
    except OSError:
        pass
    return out


def find_leak(text: str, patterns: Iterable[tuple[str, re.Pattern[str]]]) -> dict[str, str] | None:
    for name, rx in patterns:
        m = rx.search(text)
        if m:
            return {"name": name, "match": m.group(0).strip()}
    return None


def forbidden_paths(paths: Iterable[str]) -> list[str]:
    """Identify staged files that never belong in git.

    Explicitly ALLOWS tracked `.agents/rules/`, `.agents/skills/`, `.agents/hooks/`
    while blocking `.agents/tmp|scratch|state`, `.qa/`, `.work/`, `.env*`
    (incl. `.env.development`/`.staging`, excl. `.example`/`.sample`/`.template`/`.dist`),
    `.claude/settings.local.json`, logs, mobile release binaries, keystores, and service accounts.
    """
    bad: list[str] = []
    for raw in paths:
        norm = raw.replace("\\", "/")
        while norm.startswith("./"):
            norm = norm[2:]
        norm = norm.lstrip("/")
        parts = [p for p in norm.split("/") if p]
        if not parts:
            continue
        name = parts[-1]
        lower_norm = norm.lower()
        lower_name = name.lower()

        # Explicit allowlist for tracked Antigravity/Codex workspace customization dirs.
        if re.match(r"^\.agents/(?:rules|skills|hooks)(?:/|$)", lower_norm):
            continue

        # Blocked workspace scratch/ephemeral subdirs.
        if re.match(r"^(?:\.agents/(?:tmp|scratch|state)|\.qa|\.work)(?:/|$)", lower_norm):
            bad.append(raw)
            continue

        # Blocked `.env*` files (including `.env.development`, `.env.staging`, `.env.local`).
        if re.match(r"^\.env(?:\..+)?$", lower_name) and not re.search(
            r"\.(?:example|sample|template|dist)$", lower_name
        ):
            bad.append(raw)
            continue

        # Local Claude Code settings override.
        if re.search(r"(?:^|/)\.claude/settings\.local\.json$", lower_norm):
            bad.append(raw)
            continue

        # Logs, mobile release artifacts, keystores, credential dumps.
        if re.search(r"\.(?:log|apk|aab|jks|keystore|p12|pem)$", lower_name):
            bad.append(raw)
            continue
        if re.search(r"(?:service[-_]?account|firebase[-_]?adminsdk|google[-_]?credentials).*\.json$", lower_name):
            bad.append(raw)
            continue

    return bad


def oversized_paths(paths: Iterable[str], repo_root: str, limit_bytes: int = MAX_STAGED_BYTES) -> list[tuple[str, int]]:
    over: list[tuple[str, int]] = []
    root = Path(repo_root)
    for rel in paths:
        p = root / rel
        try:
            if p.is_file():
                sz = p.stat().st_size
                if sz > limit_bytes:
                    over.append((rel, sz))
        except OSError:
            continue
    return over


def configured_identity(repo_root: str, env: Mapping[str, str] | None = None) -> str | None:
    """Resolve expected git identity from PAWSTACK_COMMIT_IDENTITY or `.pawstack/identity`."""
    env_map = env if env is not None else os.environ
    for key in ("PAWSTACK_COMMIT_IDENTITY", "PAWSTACK_GIT_IDENTITY"):
        val = (env_map.get(key) or "").strip()
        if val:
            return val
    f = Path(repo_root) / ".pawstack" / "identity"
    try:
        if f.is_file():
            val = f.read_text(encoding="utf-8", errors="replace").strip()
            if val:
                return val.splitlines()[0].strip()
    except OSError:
        pass
    return None


def identity_mismatch(ident: str | None, want: str | None) -> str | None:
    """Compare git author/committer identity against expected `Name <email>` (or `Name`).

    Never throws when `ident` is unset/None; reports cleanly if expected identity is configured.
    """
    if not want or not want.strip():
        return None
    want_s = want.strip()
    if not ident or not ident.strip():
        return f"git commit identity is unset (expected `{want_s}`)"
    m = re.match(r"^(.*?)\s*<([^>]*)>", ident.strip())
    w = re.match(r"^(.*?)\s*<([^>]*)>", want_s)
    if w:
        if not m:
            return f"`{ident.strip()}` does not match allowed identity `{w.group(1)} <{w.group(2)}>`"
        if m.group(1).strip() == w.group(1).strip() and m.group(2).strip().lower() == w.group(2).strip().lower():
            return None
        return f"{m.group(1).strip()} <{m.group(2).strip()}> is not the allowed identity {w.group(1).strip()} <{w.group(2).strip()}>"
    # Name-only identity configured.
    actual_name = m.group(1).strip() if m else ident.strip()
    if actual_name == want_s:
        return None
    return f"`{actual_name}` is not the allowed commit author `{want_s}`"


def added_line_leaks(
    diff: str,
    patterns: Iterable[tuple[str, re.Pattern[str]]],
    custom_terms: Iterable[tuple[str, re.Pattern[str]]] = (),
) -> list[dict[str, str]]:
    """Scan added lines of a unified diff for leaks, exempting legal notices from custom terms."""
    base_pats = list(patterns)
    term_pats = list(custom_terms)
    hits: list[dict[str, str]] = []
    cur_file = ""
    for line in (diff or "").splitlines():
        if line.startswith("+++ "):
            cur_file = line[4:].removeprefix("b/").strip()
            continue
        if not line.startswith("+") or line.startswith("+++"):
            continue
        content = line[1:]
        is_legal = os.path.basename(cur_file).lower() in _LEGAL_EXEMPT_BASENAMES or bool(_LEGAL_LINE.search(content))
        # Always check hard secrets & machine paths even in legal files; exempt legal notices from custom personal terms.
        active = base_pats if is_legal else (term_pats + base_pats)
        leak = find_leak(content, active)
        if leak:
            hits.append({"file": cur_file, **leak})
    return hits


def _is_binary_open_call_ast(node: ast.Call) -> bool:
    mode_node: ast.AST | None = None
    if len(node.args) >= 2:
        mode_node = node.args[1]
    for kw in node.keywords:
        if kw.arg == "mode":
            mode_node = kw.value
            break
    if isinstance(mode_node, ast.Constant) and isinstance(mode_node.value, str):
        return "b" in mode_node.value
    return False


def check_python_source_utf8(
    source: str,
    rel_file: str,
    added_lines: set[int] | None = None,
) -> list[dict[str, str]]:
    """AST-based check for Python file I/O missing `encoding=` (ignores comments, docstrings, strings, obj.open)."""
    tree = ast.parse(source)
    hits: list[dict[str, str]] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        if added_lines is not None and node.lineno not in added_lines:
            continue
        if any(kw.arg == "encoding" for kw in node.keywords):
            continue
        if isinstance(node.func, ast.Name) and node.func.id == "open":
            if _is_binary_open_call_ast(node):
                continue
            seg = ast.get_source_segment(source, node) or f"open(...) (line {node.lineno})"
            hits.append({"file": rel_file, "snippet": " ".join(seg.split())})
        elif isinstance(node.func, ast.Attribute) and node.func.attr in ("read_text", "write_text"):
            seg = ast.get_source_segment(source, node) or f".{node.func.attr}(...) (line {node.lineno})"
            hits.append({"file": rel_file, "snippet": " ".join(seg.split())})
    return hits


def _check_python_line_tokens(code_line: str, rel_file: str) -> list[dict[str, str]]:
    """Tokenize fallback when full file AST is unavailable: skips comments, string literals, and `open (...)` prose."""
    try:
        raw_tokens = list(tokenize.generate_tokens(io.StringIO(code_line).readline))
    except (tokenize.TokenError, IndentationError):
        return []
    toks = [
        t
        for t in raw_tokens
        if t.type not in (tokenize.COMMENT, tokenize.NL, tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.ENDMARKER)
    ]
    hits: list[dict[str, str]] = []
    n = len(toks)
    for i, tok in enumerate(toks):
        if tok.type != tokenize.NAME or i + 1 >= n:
            continue
        nxt = toks[i + 1]
        if nxt.type != tokenize.OP or nxt.string != "(":
            continue
        # Require zero whitespace before `(` to ignore English prose like `open (return None)`.
        if tok.end != nxt.start:
            continue

        prev = toks[i - 1] if i > 0 else None
        is_dot = prev is not None and prev.type == tokenize.OP and prev.string == "."
        if tok.string == "open":
            if is_dot:
                continue  # Excludes Image.open(), webbrowser.open(), etc.
        elif tok.string in ("read_text", "write_text"):
            if not is_dot:
                continue
        else:
            continue

        # Collect balanced argument tokens inside `(...)`.
        depth = 0
        j = i + 1
        arg_tokens: list[tokenize.TokenInfo] = []
        close_tok = nxt
        while j < n:
            t = toks[j]
            if t.type == tokenize.OP and t.string == "(":
                depth += 1
            elif t.type == tokenize.OP and t.string == ")":
                depth -= 1
                close_tok = t
                if depth == 0:
                    break
            elif depth >= 1:
                arg_tokens.append(t)
            j += 1

        # Check for `encoding=` keyword.
        has_encoding = any(
            arg_tokens[k].type == tokenize.NAME
            and arg_tokens[k].string == "encoding"
            and k + 1 < len(arg_tokens)
            and arg_tokens[k + 1].type == tokenize.OP
            and arg_tokens[k + 1].string == "="
            for k in range(len(arg_tokens))
        )
        if has_encoding:
            continue

        # Check binary mode on bare `open(...)` (2nd positional or `mode=` kwarg).
        if tok.string == "open":
            is_binary = False
            arg_idx = 0
            sub_depth = 0
            k = 0
            while k < len(arg_tokens):
                at = arg_tokens[k]
                if at.type == tokenize.OP and at.string in ("(", "[", "{"):
                    sub_depth += 1
                elif at.type == tokenize.OP and at.string in (")", "]", "}"):
                    sub_depth -= 1
                elif sub_depth == 0 and at.type == tokenize.OP and at.string == ",":
                    arg_idx += 1
                elif sub_depth == 0 and at.type == tokenize.NAME and at.string == "mode":
                    if k + 2 < len(arg_tokens) and arg_tokens[k + 1].string == "=" and arg_tokens[k + 2].type == tokenize.STRING:
                        try:
                            val = ast.literal_eval(arg_tokens[k + 2].string)
                            if isinstance(val, str) and "b" in val:
                                is_binary = True
                        except (SyntaxError, ValueError):
                            pass
                elif sub_depth == 0 and arg_idx == 1 and at.type == tokenize.STRING:
                    try:
                        val = ast.literal_eval(at.string)
                        if isinstance(val, str) and "b" in val:
                            is_binary = True
                    except (SyntaxError, ValueError):
                        pass
                k += 1
            if is_binary:
                continue

        start_col = prev.start[1] if (is_dot and prev is not None) else tok.start[1]
        snippet = code_line[start_col : close_tok.end[1]].strip()
        hits.append({"file": rel_file, "snippet": snippet})
    return hits


def check_python_utf8_in_diff(diff: str, repo_root: str | None = None) -> list[dict[str, str]]:
    """Flag added Python file I/O lines missing explicit `encoding=`.

    Uses full-file stdlib `ast.parse` when `repo_root` is available (100% immune to
    comments, multi-line docstrings, and string literals), and falls back to stdlib
    `tokenize` line inspection on raw diffs without `repo_root`.
    """
    added_by_file: dict[str, list[tuple[int | None, str]]] = {}
    cur_file = ""
    cur_lineno: int | None = None

    for line in (diff or "").splitlines():
        if line.startswith("+++ "):
            cur_file = line[4:].removeprefix("b/").strip()
            cur_lineno = None
            continue
        if not cur_file.lower().endswith(".py"):
            continue
        if line.startswith("@@ "):
            m = _HUNK_NEW_START.match(line)
            cur_lineno = int(m.group(1)) if m else None
            continue
        if line.startswith("+") and not line.startswith("+++"):
            added_by_file.setdefault(cur_file, []).append((cur_lineno, line[1:]))
            if cur_lineno is not None:
                cur_lineno += 1
        elif line.startswith(" ") and cur_lineno is not None:
            cur_lineno += 1

    hits: list[dict[str, str]] = []
    for rel_file, entries in added_by_file.items():
        # Prefer AST against staged blob or working-tree file when repo_root & hunk line numbers exist.
        line_nums = {ln for ln, _ in entries if ln is not None}
        ast_done = False
        if repo_root and line_nums:
            source = git_run(repo_root, "show", f":{rel_file}")
            if source is None:
                p = Path(repo_root) / rel_file
                if p.is_file():
                    try:
                        source = p.read_text(encoding="utf-8", errors="replace")
                    except OSError:
                        source = None
            if source is not None:
                try:
                    hits.extend(check_python_source_utf8(source, rel_file, added_lines=line_nums))
                    ast_done = True
                except SyntaxError:
                    ast_done = False

        if not ast_done:
            in_triple: str | None = None
            for _, code_line in entries:
                stripped = code_line.strip()
                if in_triple is not None:
                    if in_triple in stripped:
                        in_triple = None
                    continue
                if stripped.startswith('"""') or stripped.startswith("'''"):
                    q = stripped[:3]
                    if stripped.count(q) == 1:
                        in_triple = q
                    continue
                hits.extend(_check_python_line_tokens(code_line, rel_file))
    return hits


@dataclass
class PrivacyContext:
    cwd: str
    platform: str = "win32" if os.name == "nt" else "posix"
    terms: list[tuple[str, re.Pattern[str]]] | None = None
    read_file: Callable[[str], str | None] | None = None


def check_forge_privacy(
    command: str,
    ctx: PrivacyContext,
    tool_name: str = "Bash",
    host: str = "generic",
    env: Mapping[str, str] | None = None,
) -> Verdict:
    """E2 `public-text` and E16 `repo-private` checks on `gh` commands."""
    if not command or not command.strip():
        return allow()
    shell = detect_shell(tool_name, host=host, platform=ctx.platform, env=env)
    ps = is_powershell(shell)
    hits: list[Verdict] = []
    extra_terms = ctx.terms if ctx.terms is not None else load_terms(ctx.cwd, env=env)
    patterns = list(extra_terms) + DEFAULT_FORGE_LEAK_PATTERNS

    def _read(path_arg: str) -> str:
        if ctx.read_file is not None:
            return ctx.read_file(path_arg) or ""
        try:
            full = os.path.abspath(os.path.join(ctx.cwd, host_path(path_arg, platform=ctx.platform)))
            return Path(full).read_text(encoding="utf-8", errors="replace")
        except OSError:
            return ""

    for seg in segments(command, ps=ps):
        bin_name = re.sub(r"\.exe$", "", os.path.basename(seg[0]), flags=re.IGNORECASE).lower()
        if bin_name != "gh":
            continue
        h = gh_args(seg[1:])
        h0 = h[0] if len(h) > 0 else ""
        h1 = h[1] if len(h) > 1 else ""

        # E16: repo-private.
        if h0 == "repo" and h1 == "create" and (not has_flag(h, ["--private", "--internal"]) or has_flag(h, ["--public"])):
            hits.append(
                deny(
                    "E16:repo-private",
                    "New repositories must default to `--private` (`--public` or omitted visibility is blocked).",
                    "Pass `--private` (or `--internal`); making a repository public requires the owner's go.",
                )
            )
        if (h0 == "repo" and h1 == "edit" and re.search(r"public", flag_value(h, ["--visibility"]) or "", re.IGNORECASE)) or (
            h0 == "api" and any(re.match(r"^(?:private=false|visibility=public)$", t, re.IGNORECASE) for t in h)
        ):
            hits.append(
                deny(
                    "E16:repo-private",
                    "Changing repository visibility to public is reserved for the owner.",
                    "Ask the owner to change visibility after a full E2 leak scan.",
                )
            )

        # E2: public-text on forge write commands.
        api_write = h0 == "api" and (
            has_flag(h, ["-f", "-F", "--field", "--raw-field", "--input"])
            or bool(re.match(r"^(?:POST|PATCH|PUT)$", flag_value(h, ["-X", "--method"]) or "", re.IGNORECASE))
        )
        is_forge_write = (
            (h0 in ("pr", "issue", "release") and h1 in ("create", "edit", "comment", "review", "merge"))
            or api_write
            or (h0 == "repo" and h1 == "edit")
        )
        if is_forge_write:
            blob_parts = [" ".join(seg)]
            file_flag = flag_value(h, ["--input"]) if h0 == "api" else flag_value(h, ["--body-file", "--notes-file", "-F"])
            if file_flag and file_flag != "-":
                blob_parts.append(_read(file_flag))
            for hb in heredoc_bodies(command):
                blob_parts.append(hb["body"])
            leak = find_leak("\n".join(blob_parts), patterns)
            if leak:
                hits.append(
                    deny(
                        "E2:public-text",
                        f"{leak['name']} detected in text bound for the forge (`{leak['match'][:60]}`).",
                        "Remove personal paths, IPs, emails, secrets, and private terms before posting (PR edit history retains old text).",
                    )
                )

    return strongest(hits)
