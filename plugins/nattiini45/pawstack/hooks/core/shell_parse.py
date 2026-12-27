"""Tokenized shell/PowerShell parser and safe non-interactive subprocess helpers.

Ported from PR #6's hooks/lib.mjs with PowerShell backtick-only escaping,
here-string/heredoc stripping, and actual-shell detection (never OS-equals-shell).
"""

from __future__ import annotations

import os
import re
import subprocess
import tempfile
from typing import Mapping, Sequence

# `<<EOF`, `<<-'EOF'`, but NOT `<<<` here-strings.
_HEREDOC_START = re.compile(r"(?<!<)<<(?!<)-?\s*(['\"]?)([A-Za-z_][A-Za-z0-9_]*)\1")
_HEREDOC_FULL = re.compile(
    r"(\S+)[^\n]*?(?<!<)<<(?!<)-?\s*(['\"]?)([A-Za-z_][A-Za-z0-9_]*)\2[^\n]*\n([\s\S]*?)\n\s*\3\s*(?:\n|$)"
)
_PS_HERESTRING = re.compile(r"@\"[\s\S]*?\r?\n\"@|@'[\s\S]*?\r?\n'@")

_SHELL_KEYWORDS = frozenset(
    {"if", "then", "else", "elif", "do", "while", "until", "!", "time", "exec", "command", "{", "}", "(", ")", "&"}
)
_ENV_ASSIGN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")

_GIT_VALUED_GLOBALS = frozenset({"-c", "-C", "--git-dir", "--work-tree", "--namespace", "--exec-path"})
_GH_VALUED_GLOBALS = frozenset({"-R", "--repo", "--hostname"})

_NO_PROMPT_ENV = {
    "GIT_TERMINAL_PROMPT": "0",
    "GCM_INTERACTIVE": "never",
    "GIT_ASKPASS": "",
    "SSH_ASKPASS": "",
}


def detect_shell(
    tool_name: str = "",
    host: str = "generic",
    platform: str | None = None,
    env: Mapping[str, str] | None = None,
) -> str:
    """Detect actual command shell (`ps51`, `pwsh`, `bash`, `sh`), never OS alone."""
    env_map = env if env is not None else os.environ
    override = (env_map.get("PAWSTACK_SHELL") or "").strip().lower()
    if override in ("ps51", "powershell5", "powershell"):
        return "ps51"
    if override in ("pwsh", "powershell7", "ps7"):
        return "pwsh"
    if override in ("bash", "git-bash", "gitbash", "zsh"):
        return "bash"
    if override == "sh":
        return "sh"

    plat = platform or ("win32" if os.name == "nt" else "posix")
    h = (host or "").strip().lower()
    t = (tool_name or "").strip().lower()

    # MCode's native `bash` tool executes PowerShell on Windows (unless PAWSTACK_SHELL overrides above).
    if plat == "win32" and h == "mcode" and t in ("", "bash", "shell", "powershell", "ps", "ps51"):
        return "ps51"

    if t in ("bash", "git_bash", "sh"):
        return "bash"
    if t in ("powershell", "ps", "ps51"):
        return "ps51"
    if t == "pwsh":
        return "pwsh"

    if plat == "win32":
        if h == "antigravity":
            return "ps51"
        if h in ("claude-code", "qoder", "zcode", "workbuddy"):
            return "bash"
        # Hermes / generic terminal on Windows: inspect SHELL env if set.
        shell_env = (env_map.get("SHELL") or "").lower()
        if "bash" in shell_env or "zsh" in shell_env:
            return "bash"
        if "pwsh" in shell_env:
            return "pwsh"
        if "powershell" in shell_env:
            return "ps51"
        # Hermes on Windows invokes Git Bash for `terminal` even when parent env lacks SHELL.
        if h == "hermes":
            return "bash"
        return "ps51"
    return "bash"


def is_powershell(shell: str) -> bool:
    return shell in ("ps51", "pwsh")


def strip_heredoc_bodies(cmd: str, ps: bool = False) -> str:
    """Remove heredoc bodies (and PS here-strings when ps=True), keeping shell lines."""
    text = _PS_HERESTRING.sub('""', cmd) if ps else cmd
    if ps:
        return text
    out: list[str] = []
    end_tag: str | None = None
    for line in re.split(r"\r?\n", text):
        if end_tag is not None:
            if line.strip() == end_tag:
                end_tag = None
            continue
        m = _HEREDOC_START.search(line)
        if m:
            end_tag = m.group(2)
        out.append(line)
    return "\n".join(out)


def strip_quoted_and_heredocs(cmd: str, ps: bool = False) -> str:
    """Strip heredoc/here-string bodies and quoted literal contents.

    Critical PowerShell rule: in PowerShell double quotes, backtick (`) is the
    ONLY escape character; backslash-quote (\\") closes the string!
    """
    text = strip_heredoc_bodies(cmd, ps=ps)
    out: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        c = text[i]
        if c == "'":
            # Both POSIX and PowerShell single-quoted strings have no backslash escape.
            # PowerShell uses '' inside '...' to represent a literal apostrophe.
            j = i + 1
            while j < n:
                if text[j] == "'":
                    if ps and j + 1 < n and text[j + 1] == "'":
                        j += 2
                        continue
                    break
                j += 1
            out.append("''")
            i = j + 1 if j < n else n
            continue
        if c == '"':
            j = i + 1
            while j < n:
                if ps:
                    if text[j] == "`" and j + 1 < n:
                        j += 2
                        continue
                    if text[j] == '"':
                        break
                else:
                    if text[j] == "\\" and j + 1 < n:
                        j += 2
                        continue
                    if text[j] == '"':
                        break
                j += 1
            out.append('""')
            i = j + 1 if j < n else n
            continue
        out.append(c)
        i += 1
    return "".join(out)


def heredoc_bodies(cmd: str) -> list[dict[str, str]]:
    """Extract POSIX heredoc heads and bodies (ignoring `<<<` here-strings)."""
    res: list[dict[str, str]] = []
    for m in _HEREDOC_FULL.finditer(cmd):
        res.append({"head": m.group(0).split("\n", 1)[0], "body": m.group(4)})
    return res


def tokenize(cmd: str, ps: bool = False) -> list[str]:
    """Tokenize a shell command into args and operator tokens (&&, ||, ;, |)."""
    tokens: list[str] = []
    cur: list[str] = []
    quote: str | None = None
    has = False
    esc = "`" if ps else "\\"
    n = len(cmd)
    i = 0

    def push() -> None:
        nonlocal has
        if has:
            tokens.append("".join(cur))
            cur.clear()
            has = False

    while i < n:
        c = cmd[i]
        if quote is not None:
            if c == quote:
                if ps and quote == "'" and i + 1 < n and cmd[i + 1] == "'":
                    cur.append("'")
                    i += 2
                    continue
                quote = None
            elif ps and c == "`" and quote == '"' and i + 1 < n:
                cur.append(cmd[i + 1])
                i += 2
                continue
            elif not ps and c == "\\" and quote == '"' and i + 1 < n and cmd[i + 1] in '$`"\\':
                cur.append(cmd[i + 1])
                i += 2
                continue
            else:
                cur.append(c)
            i += 1
            continue

        if c in ("'", '"'):
            quote = c
            has = True
            i += 1
            continue
        if c == "#" and not has:
            while i + 1 < n and cmd[i + 1] != "\n":
                i += 1
            i += 1
            continue
        if c == esc and i + 1 < n and cmd[i + 1] == "\n":
            i += 2
            continue
        if c == esc and i + 1 < n:
            cur.append(cmd[i + 1])
            has = True
            i += 2
            continue
        if c.isspace() and c != "\n":
            push()
            i += 1
            continue
        if c in ("\n", ";"):
            push()
            tokens.append(";")
            i += 1
            continue
        if c == "&" and i + 1 < n and cmd[i + 1] == "&":
            push()
            tokens.append("&&")
            i += 2
            continue
        if c == "|" and i + 1 < n and cmd[i + 1] == "|":
            push()
            tokens.append("||")
            i += 2
            continue
        if c == "|":
            push()
            tokens.append("|")
            i += 1
            continue
        cur.append(c)
        has = True
        i += 1

    push()
    return tokens


def segments(cmd: str, ps: bool = False) -> list[list[str]]:
    """Split a command into per-command argv lists without leading keywords/env vars."""
    cleaned = strip_heredoc_bodies(cmd, ps=ps)
    raw_segs: list[list[str]] = []
    cur: list[str] = []
    for tok in tokenize(cleaned, ps=ps):
        if tok in (";", "&&", "||", "|"):
            if cur:
                raw_segs.append(cur)
                cur = []
        else:
            cur.append(tok)
    if cur:
        raw_segs.append(cur)

    result: list[list[str]] = []
    for seg in raw_segs:
        stripped = [re.sub(r"[)}]+$", "", re.sub(r"^[({]+", "", t)) for t in seg]
        stripped = [t for t in stripped if t]
        idx = 0
        while idx < len(stripped) and (
            stripped[idx] in _SHELL_KEYWORDS or bool(_ENV_ASSIGN.match(stripped[idx]))
        ):
            idx += 1
        tail = stripped[idx:]
        if tail:
            result.append(tail)
    return result


def flag_value(tokens: Sequence[str], names: Sequence[str]) -> str | None:
    for i, tok in enumerate(tokens):
        for name in names:
            if tok == name and i + 1 < len(tokens):
                return tokens[i + 1]
            if tok.startswith(name + "="):
                return tok[len(name) + 1 :]
    return None


def has_flag(tokens: Sequence[str], names: Sequence[str]) -> bool:
    for tok in tokens:
        for name in names:
            if tok == name or tok.startswith(name + "="):
                return True
    return False


def _after_globals(args: Sequence[str], valued: frozenset[str]) -> list[str]:
    i = 0
    n = len(args)
    while i < n and args[i].startswith("-"):
        i += 2 if args[i] in valued else 1
    return list(args[i:])


def git_args(args: Sequence[str]) -> list[str]:
    return _after_globals(args, _GIT_VALUED_GLOBALS)


def gh_args(args: Sequence[str]) -> list[str]:
    return _after_globals(args, _GH_VALUED_GLOBALS)


def positionals(args: Sequence[str], valued: Sequence[str] = ()) -> list[str]:
    valued_set = set(valued)
    out: list[str] = []
    i = 0
    n = len(args)
    while i < n:
        tok = args[i]
        if tok == "--":
            out.extend(args[i + 1 :])
            break
        if tok in valued_set:
            i += 2
            continue
        if not tok.startswith("-"):
            out.append(tok)
        i += 1
    return out


def host_path(path: str, platform: str | None = None) -> str:
    """Translate MSYS/Git Bash paths (`/c/x`, `/tmp/x`) on Windows."""
    plat = platform or ("win32" if os.name == "nt" else "posix")
    if plat != "win32":
        return path
    m = re.match(r"^/([A-Za-z])(/.*)?$", path)
    if m:
        return f"{m.group(1).upper()}:{m.group(2) or '/'}"
    if re.match(r"^/tmp(/|$)", path):
        rest = path[4:].lstrip("/")
        return os.path.join(tempfile.gettempdir(), rest) if rest else tempfile.gettempdir()
    return path


def run_cmd(
    args: Sequence[str],
    cwd: str | None = None,
    timeout: float = 8.0,
) -> str | None:
    """Run an external command non-interactively; fail open (return None) on error."""
    env = dict(os.environ)
    env.update(_NO_PROMPT_ENV)
    env.setdefault("GIT_SSH_COMMAND", "ssh -o BatchMode=yes")
    kwargs: dict[str, object] = {
        "cwd": cwd,
        "timeout": timeout,
        "env": env,
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.DEVNULL,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
    }
    if os.name == "nt":
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        res = subprocess.run(list(args), **kwargs)  # type: ignore[arg-type]
        if res.returncode != 0:
            return None
        return res.stdout.rstrip()
    except (OSError, subprocess.SubprocessError):
        return None


def git_run(cwd: str, *args: str, timeout: float = 8.0) -> str | None:
    return run_cmd(["git", *args], cwd=cwd, timeout=timeout)


def default_branch(cwd: str) -> str | None:
    ref = git_run(cwd, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD")
    if ref:
        return ref.removeprefix("origin/")
    for b in ("main", "master"):
        if git_run(cwd, "rev-parse", "--verify", "--quiet", f"refs/remotes/origin/{b}") is not None:
            return b
    return None
