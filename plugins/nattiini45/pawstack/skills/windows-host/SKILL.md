---
name: windows-host
description: Load on Windows before the first shell command. Detect the real shell, keep scripts in files, explicit UTF-8, safe paths, endings and deletes.
---
<!-- AUTO-GENERATED from skills/windows-host/SKILL.md — do not edit directly -->
# Windows host
1. Name the shell you are in: PowerShell 5.1, pwsh, Git Bash or cmd. Never infer it from the OS. PowerShell syntax only in PowerShell, POSIX only in Bash. Commands handed to the owner name their shell.
2. PowerShell 5.1: chain with `;` and check `$LASTEXITCODE` (no `&&` or `||`); call `curl.exe`, not the `curl` alias; keep `.ps1` files ASCII; write `$env:VAR`, never a bare `$VAR`; use single-quoted here-strings (`@'...'@` + `.Replace()`) for text containing backticks; wrap collections in `@(...)` before `.Count` under `Set-StrictMode`.
3. Git Bash: set `MSYS_NO_PATHCONV=1` for arguments that start with `/`; native programs get `C:/...` paths.
4. Scripts over one line, or with quotes, apostrophes or backslashes, go in a file under <repo>/.pawstack-tmp/<run>/ and run from there. Commit messages go through `-F`. No inline heredoc Python or Node.
5. Text: set `PYTHONUTF8=1`; pass `encoding="utf-8"` on file I/O; write UTF-8 without BOM for JSON and JS; read PowerShell output as `utf-8-sig`. Edit JSON by parse and dump. Call the venv interpreter by path; `python` may be the Store alias.
6. Exit codes are not outcomes: PowerShell 5.1 wraps native stderr as errors, robocopy 0 to 7 means success, a pipe returns the last code. Read the output.
7. Line endings: read `core.autocrlf`, `.gitattributes` and `git ls-files --eol` before editing; keep each file's endings; re-check touched files after edits.
8. Paths: a short scratch root, never `/tmp` for Windows programs. Normalise separators before comparing. Long argument lists go through a file; cmd stops at 8 KB.
9. Deletes: `git worktree remove` or `Remove-Item -LiteralPath`; unlink junctions first; never `cmd /c rd`.
10. Sandboxed hosts: a local server is reachable only from the command that started it, so start, probe and stop it in one command. Retry a transient Node `EPERM: mkdir` up to twice.

**Reply:** the machine facts you read (shell, autocrlf, free space) and anything you changed.
