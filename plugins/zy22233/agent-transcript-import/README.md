# Agent Transcript Import

You finished a task in another AI coding agent — Codex, Claude Code, CodeBuddy, Trae, WorkBuddy, Qoder — and now you want to continue inside MiniMax Code. Copy-pasting that transcript back by hand is slow and lossy. This Plugin turns those on-disk session transcripts into readable Markdown, lets the agent read them directly, and distills them into a short handoff summary.

## Try it

```text
List the Codex sessions stored on this machine, import the most recent one into this conversation, and summarize what it changed, what it decided, and what is still unfinished.
```

Expected result: a Markdown transcript such as `imported/codex-2026-12-10.md` next to the agent's summary, plus a `imported/<name>-handoff.md` file that lists what was done, which files were produced, which decisions were made and why, and what remains open.

## What is in this Plugin

- `skills/agent-transcript-import/SKILL.md` — discovers transcripts on this machine, converts them, and folds the result into the current conversation
- `skills/mcode-cross-session-import/SKILL.md` — brings work from another MiniMax Code conversation, another Agent, or a child Agent into the current conversation
- `scripts/discover_transcripts.py` — lists candidate transcripts across known agent stores, newest first
- `scripts/Import-AgentTranscript.ps1` — PowerShell 5.1 converter, no Python needed
- `scripts/import_agent_transcript.py` — cross-platform converter with `--clean-only`, `--tail`, `--grep` and `--max-chars`
- `scripts/labels.zh-CN.json` — output labels for the PowerShell converter, kept out of the script so Windows PowerShell 5.1 can parse the file as ASCII

Supported transcript layouts: Codex rollout JSONL (`type` = `session_meta` / `response_item` / `event_msg`), Claude Code and CodeBuddy style JSONL (`type` = `user` / `assistant` with a nested `message`), and generic JSONL with `role` plus `content`. Noise blocks such as environment or system-reminder wrappers are dropped automatically.

## Requirements

- **Windows 10/11**: Windows PowerShell 5.1 (built in) for the converter, and/or any Python 3.8+ interpreter for the discovery and Python converter
- **macOS / Linux**: Python 3.8+ (`python3`); the PowerShell converter is Windows-only
- No account, no API key, no paid service, and no package installation are required

## What this Plugin does NOT do

- **No credentials**: it never reads, writes, requests, or transmits an API key, token, password, cookie, or any other authentication secret.
- **No network access**: the shipped scripts run entirely on the local machine and open no TCP, UDP, or WebSocket connection. No remote service is contacted, and there is no telemetry or analytics of any kind.
- **No source mutation**: the scripts only read the transcript you point them at and write the output file you name. The original agent store is never modified.
- **No installers, native binaries, or symlinks** are bundled.

## Data handled

- **Read**: transcript JSONL files that already exist under your home directory, for example `~/.codex/sessions`, `~/.claude/projects`, `~/.codebuddy/projects`, `~/.trae-cn/memory/projects`, `~/.workbuddy/projects`, `~/.qoder/logs/sessions`. The file you select is parsed in memory.
- **Written**: one Markdown file at the output path you choose, plus an optional handoff summary in the same directory.
- **Not read or sent anywhere else**: nothing is uploaded, and no content leaves the machine.

## Supported platforms

- **Windows 10/11** — verified. Windows PowerShell 5.1 converted a 7.6 MB Codex transcript (85 tool calls) in about three seconds, and the Python converter produced the same transcript shape.
- **macOS / Linux** — the Python converter is portable (standard library only, no third-party packages), but it was not executed on a non-Windows host for this submission.

## Verification

- Both converters were run against real local transcripts from Codex, CodeBuddy, and WorkBuddy, and their output was compared.
- The package passes the repository validator (`npm run validate`) and the MiniMax Code Desktop recognition check.

## Compatibility note

The root `plugin.json` is the portable Agent Plugins 1.0 manifest, so installing the package directly from this repository gives you the two Skills and the scripts. The MiniMax-specific `.minimax-plugin/plugin.json` additionally declares the display name, icon, dark icon, category, and example queries; those declarations take effect when the package is installed through MiniMax Code Desktop or the Marketplace sync.
