"""E18/E19 shell-aware command hygiene, inline scripts, bounded waits, and Windows /tmp guard."""

from __future__ import annotations

import os
import re
import shutil
from typing import Callable, Mapping

from .shell_parse import (
    detect_shell,
    heredoc_bodies,
    is_powershell,
    segments,
    strip_heredoc_bodies,
    strip_quoted_and_heredocs,
)
from .types import Verdict, allow, deny, strongest, warn

_PS_IN_BASH = re.compile(
    r"\b(Get-ChildItem|Select-String|Select-Object|ForEach-Object|Where-Object|Test-Path|"
    r"Remove-Item|Get-Content|Set-Content|Out-File|Write-Host|New-Item|Set-Location|Start-Sleep)\b"
    r"|\$env:[A-Za-z_]|(?:^|[;&|]\s*)cd\s+/d\s",
    re.MULTILINE,
)
_INTERPRETER = re.compile(r"(?:^|[\s;&|(])(?:python3?|py|node|deno|bun)(?:\.exe)?(?=\s|$)")
_INLINE_EVAL = re.compile(r"\b(python3?|py|node)\s+(?:-c|-e)\s+([\"'])([\s\S]*?)\2")
_MULTILINE_COMMIT = re.compile(r"\bgit\s+commit\b[^\n]*\s-m\s+(\"[^\"]*\n|'[^']*\n)")
_SED_INPLACE = re.compile(r"\bsed\s+-i\b[^\n]*\.(?:m?[jt]sx?|py|cs|cpp|h|json|md)\b")
_BOUNDED_GUARD = re.compile(
    r"\btimeout\s+\d|\bdeadline\b|\bSECONDS\b|\$\(\(\s*[A-Za-z_]+\s*[-+<>]|\s-(?:ge|gt|le|lt)\s+\d",
    re.IGNORECASE,
)
_SECRET_DUMP_TARGETS = re.compile(
    r"(?:^|[/\\])(?:\.env(?:\.local|\.production|\.staging|\.development)?|[^/\s]*service[-_]?account[^/\s]*\.json|[^/\s]+\.(?:pem|key|jks|keystore))$",
    re.IGNORECASE,
)


def check_shell(
    command: str,
    tool_name: str = "Bash",
    host: str = "generic",
    platform: str | None = None,
    run_in_background: bool = False,
    env: Mapping[str, str] | None = None,
    which_fn: Callable[[str], str | None] | None = None,
) -> Verdict:
    """Evaluate shell-specific hazards using actual shell detection (not OS alone)."""
    if not command or not command.strip():
        return allow()

    plat = platform or ("win32" if os.name == "nt" else "posix")
    shell = detect_shell(tool_name, host=host, platform=plat, env=env)
    ps = is_powershell(shell)
    shell_text = strip_heredoc_bodies(command, ps=ps)
    code = strip_quoted_and_heredocs(command, ps=ps)
    hits: list[Verdict] = []

    # 1. Actual-shell syntax guards (fixes OS-equals-shell bug & PS \" bug).
    if shell == "ps51":
        if "&&" in code or "||" in code:
            hits.append(
                deny(
                    "E19:ps51-chaining",
                    "Windows PowerShell 5.1 does not support `&&` or `||` command chaining.",
                    "Use `;` and check `$LASTEXITCODE` / `$?` instead, or run inside a POSIX Bash tool.",
                )
            )
    elif shell in ("bash", "sh"):
        if _PS_IN_BASH.search(code):
            hits.append(
                deny(
                    "E19:shell-mismatch",
                    "PowerShell or cmd syntax was sent to a POSIX Bash shell.",
                    "Use POSIX commands in Bash or invoke the PowerShell tool instead.",
                )
            )

    # 2. Per-segment checks (bare curl in PS 5.1, missing rg, secret file dumps).
    which = which_fn or shutil.which
    for seg in segments(command, ps=ps):
        bin_raw = seg[0]
        bin_lower = os.path.basename(bin_raw).lower()
        rest = seg[1:]

        if shell == "ps51" and bin_lower == "curl":
            hits.append(
                deny(
                    "E19:ps51-bare-curl",
                    "In PowerShell 5.1, bare `curl` aliases `Invoke-WebRequest` with incompatible flags.",
                    "Call `curl.exe` explicitly or use `Invoke-RestMethod`.",
                )
            )

        if bin_lower in ("rg", "rg.exe") and which("rg") is None:
            hits.append(
                deny(
                    "E19:missing-rg",
                    "`rg` (ripgrep) is not installed on PATH in this environment.",
                    "Use `Select-String`, `git grep`, or Python `pathlib`/`re` instead of `rg`.",
                )
            )

        if bin_lower in ("cat", "type", "get-content", "gc", "more", "less", "head", "tail"):
            for tok in rest:
                if not tok.startswith("-") and _SECRET_DUMP_TARGETS.search(tok):
                    hits.append(
                        deny(
                            "E2:secret-file-dump",
                            f"Printing secret/credential file `{tok}` exposes raw secrets into transcript logs.",
                            "Inspect only key names programmatically or check existence without printing secret values.",
                        )
                    )
                    break

    # 3. Inline scripts (E19): heredoc > 40 lines fed to interpreter; multi-line/complex -c/-e.
    # Allows `cat > script.py <<'EOF'` (writing a file is the remedy) AND trivial 1-line `python -c "print('a\nb')"`.
    if not ps:
        for h in heredoc_bodies(command):
            if _INTERPRETER.search(h["head"].split("<<", 1)[0]) and len(h["body"].splitlines()) > 40:
                hits.append(
                    deny(
                        "E19:inline-script",
                        "Inline heredoc script exceeds 40 lines and risks quoting/EOF failures.",
                        "Write the script to the session scratch folder and execute the file.",
                    )
                )
                break

    for m in _INLINE_EVAL.finditer(shell_text):
        body = m.group(3)
        has_real_newline = "\n" in body
        too_long = len(body) > 300
        # Trivial 1-liner like `python -c "print('a\nb')"` has no real newline and short length -> ALLOW!
        if has_real_newline or too_long:
            hits.append(
                deny(
                    "E19:inline-script",
                    f"Multi-line or oversized inline `{m.group(1)}` script breaks on shell quoting.",
                    "Write the script to a scratch file and run the file instead.",
                )
            )
            break

    if _MULTILINE_COMMIT.search(shell_text):
        hits.append(
            warn(
                "E19:multiline-commit-msg",
                "Multi-line commit message passed inline via `-m`.",
                "Write the message to a scratch file and use `git commit -F <file>`.",
            )
        )
    if _SED_INPLACE.search(code):
        hits.append(
            warn(
                "E19:sed-inplace-source",
                "In-place `sed -i` on source code risks quoting/line-ending corruption.",
                "Use the dedicated file edit tool instead.",
            )
        )

    # 4. Bounded background waits (E18).
    if run_in_background:
        if re.search(r"\btail\s+-[a-zA-Z]*f", shell_text) and not re.search(r"\btimeout\s+\S+\s+tail\b", shell_text):
            hits.append(
                deny(
                    "E18:bounded-wait",
                    "`tail -f` in the background has no hard stop and can outlive the session.",
                    "Wrap it in `timeout <seconds> tail -f ...` or wait on the process exit code.",
                )
            )
        elif re.search(r"\buntil\b|\bwhile\s+(?:true\b|:|!)", shell_text) and not _BOUNDED_GUARD.search(shell_text):
            hits.append(
                deny(
                    "E18:bounded-wait",
                    "Background polling loop has no hard timeout or attempt bound.",
                    "Wrap in `timeout <seconds>` or add a bounded attempt counter (`-ge N` / `SECONDS` / `deadline`).",
                )
            )

    return strongest(hits)


def check_file_path_windows(
    file_path: str,
    platform: str | None = None,
) -> Verdict:
    """E19: block `/tmp/...` paths in file tools on Windows."""
    plat = platform or ("win32" if os.name == "nt" else "posix")
    if plat == "win32" and re.match(r"^/tmp(?:/|$)", file_path or ""):
        return deny(
            "E19:windows-tmp",
            f"POSIX path `{file_path}` does not resolve consistently across Windows programs.",
            "Use the session scratch folder or an explicit Windows path (e.g. `tempfile.gettempdir()`).",
        )
    return allow()
