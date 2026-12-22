"""E19/E20 PostToolUse checks: UTF-8 BOM, mojibake, mixed CRLF/LF, PS1 encoding, gate edits, exit-code hints."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
from typing import Any, Sequence

from .shell_parse import host_path
from .types import Verdict, allow, warn

DEFAULT_GATE_PATTERNS = ("size-limit", "bundle-size", "budget", "threshold", "coverage", "perf-budget")
_NO_BOM_EXT = re.compile(r"\.(?:json|m?js|cjs|ts|tsx|ya?ml|py)$", re.IGNORECASE)
_MOJIBAKE = re.compile(r"\u00c3[\u0080-\u00bf]|\u00e2\u20ac|\ufffd")
_GATE_FIELD = re.compile(r"\b(?:maxSize|max_size|budget|threshold|timeout|retries|coverageThreshold)\b\s*[:=]")

_EDIT_TOOLS = frozenset({"Edit", "Write", "MultiEdit", "edit_file", "write_file", "patch"})
_SHELL_TOOLS = frozenset({"Bash", "PowerShell", "run_command", "terminal"})


def _extract_edited_text(tool_input: dict[str, Any]) -> str:
    """Extract newly written text across Edit, Write, MultiEdit, edit_file, write_file, patch."""
    chunks: list[str] = []
    for key in ("new_string", "Replacement", "content", "Content"):
        val = tool_input.get(key)
        if isinstance(val, str):
            chunks.append(val)
    for list_key in ("edits", "Edits"):
        edits = tool_input.get(list_key)
        if isinstance(edits, list):
            for item in edits:
                if isinstance(item, dict):
                    for k in ("new_string", "Replacement", "content"):
                        v = item.get(k)
                        if isinstance(v, str):
                            chunks.append(v)
    return "\n".join(chunks)


def check_post_tool(
    tool_name: str,
    tool_input: dict[str, Any],
    tool_response: Any = None,
    cwd: str = "",
    gate_patterns: Sequence[str] = DEFAULT_GATE_PATTERNS,
    platform: str | None = None,
) -> Verdict:
    """Inspect PostToolUse results for encoding hygiene, gate weakening, and shell exit-code traps."""
    notes: list[str] = []
    rule_ids: list[str] = []
    ti = tool_input if isinstance(tool_input, dict) else {}

    if tool_name in _EDIT_TOOLS:
        raw_path = str(ti.get("file_path") or ti.get("path") or ti.get("Path") or ti.get("TargetFile") or "")
        if raw_path:
            translated = host_path(raw_path, platform=platform)
            abs_p = Path(translated) if os.path.isabs(translated) else Path(cwd or os.getcwd()) / translated
            try:
                rel = os.path.relpath(str(abs_p), cwd or os.getcwd()).replace("\\", "/")
            except ValueError:
                rel = str(abs_p).replace("\\", "/")

            if abs_p.is_file():
                try:
                    buf = abs_p.read_bytes()
                except OSError:
                    buf = b""
                if buf:
                    has_utf8_bom = buf.startswith(b"\xef\xbb\xbf")
                    text = buf.decode("utf-8", errors="replace")

                    if has_utf8_bom and _NO_BOM_EXT.search(abs_p.name):
                        rule_ids.append("E20:utf8-bom")
                        notes.append(f"E20: `{rel}` starts with a UTF-8 BOM; JSON/JS/Python parsers reject or misread it.")

                    if _MOJIBAKE.search(text):
                        rule_ids.append("E20:mojibake")
                        notes.append(f"E20: `{rel}` contains mojibake (`Ã.`, `â€`, or U+FFFD); check file encoding.")

                    # Fixed PR #2 bug: verify FULL 3-byte UTF-8 BOM (EF BB BF) for non-ASCII .ps1 files.
                    if abs_p.suffix.lower() == ".ps1" and re.search(r"[^\x00-\x7f]", text) and not has_utf8_bom:
                        rule_ids.append("E20:ps1-encoding")
                        notes.append(f"E20: `{rel}` has non-ASCII characters without a full 3-byte UTF-8 BOM; PowerShell 5.1 misreads it.")

                    crlf = text.count("\r\n")
                    lf = text.count("\n") - crlf
                    if crlf > 0 and lf > 0:
                        rule_ids.append("E20:mixed-eol")
                        notes.append(f"E20: `{rel}` mixes CRLF ({crlf}) and LF ({lf}) line endings; keep one ending throughout.")

            # E20: gate-edit detection across Edit (`new_string`), Write (`content`), AND MultiEdit (`edits`).
            gate_rx = re.compile("|".join(re.escape(p) for p in gate_patterns if p), re.IGNORECASE) if gate_patterns else None
            edited_text = _extract_edited_text(ti)
            if (gate_rx and gate_rx.search(rel)) or _GATE_FIELD.search(edited_text):
                rule_ids.append("E20:gate-edit")
                notes.append(
                    f"E20: `{rel}` touches a gate/budget/threshold/timeout/retry. Gates are never loosened to pass without owner approval."
                )

    if tool_name in _SHELL_TOOLS:
        cmd = str(ti.get("CommandLine") or ti.get("command") or ti.get("cmd") or "")
        resp = tool_response if isinstance(tool_response, str) else json.dumps(tool_response or "", ensure_ascii=True)
        if "NativeCommandError" in resp:
            rule_ids.append("E19:ps51-stderr")
            notes.append("E19: PowerShell 5.1 wrapped native stderr as NativeCommandError; inspect actual output and `$LASTEXITCODE`.")
        if re.search(r"\brobocopy\b", cmd, re.IGNORECASE):
            rule_ids.append("E19:robocopy-code")
            notes.append("E19: robocopy exit codes 0-7 indicate success (1 = files copied); 8+ are failures.")
        if (
            re.search(r"\|\s*(?:tail|head|grep|Select-Object)\b", cmd)
            and re.search(r"\b(?:test|unittest|pytest|vitest|jest|build|tsc)\b", cmd)
            and not re.search(r"pipefail|PIPESTATUS", cmd)
        ):
            rule_ids.append("E19:pipe-exit-code")
            notes.append("E19: The exit code belongs to the last command in the pipe, not the test/build; read the test summary directly.")

    if not notes:
        return allow()
    return warn(",".join(dict.fromkeys(rule_ids)), "\n".join(notes))
