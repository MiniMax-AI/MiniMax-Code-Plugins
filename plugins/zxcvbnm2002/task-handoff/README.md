# Task Handoff

Task Handoff packages the task currently running in a conversation into a self-contained handoff document, so the next Agent can continue without the original conversation context. Use it when work must move to a new conversation, another Agent, or another person without losing goals, decisions, failed attempts, file state, or next steps.

## Try it

```text
把当前任务交接给下一个 agent
```

Other example prompts:

- `生成一份无损任务交接文档`
- `把当前任务交接给新对话继续做`

## Expected result

- The Skill writes a handoff document to `<workspace>/.minimax/handoffs/<slug>-<YYYYMMDD-HHmm>.md`, falling back to `~/.minimax/handoffs/` when the workspace is not writable. The document records the task goal and acceptance criteria, explicit non-goals, current state with verified and unverified items, key decisions and rejected alternatives, lessons and pitfalls, a file and command map, ordered next steps, open questions and risks, and the source conversation reference.
- If you name an existing conversation or an Agent, the Skill also delivers a short message pointing to the handoff document and starts the takeover through the host's session-dispatch capability when available. If no target is named, it only writes the document and reports the path.
- The final reply includes the handoff path, delivery status, 3–5 highlights, and remaining items that need your confirmation.

## What it contains

- `skills/task-handoff/SKILL.md` — the handoff procedure and output contract.
- `skills/task-handoff/references/handoff-template.md` — the handoff document template and lossless-handoff self-check.

## Requirements

- No executables, accounts, or paid services are required.
- Supported platforms: MiniMax Code environments that load Agent Skills. Automatic delivery to another conversation or Agent depends on the host providing session-dispatch tools; without them, the Skill still writes the handoff document.

## Data and network

- No network access, credentials, or telemetry.
- Reads the current conversation history and relevant workspace files to verify task state, and writes a Markdown handoff document locally under `<workspace>/.minimax/handoffs/` or `~/.minimax/handoffs/`.
- The document is plain Markdown. The Skill instructs the Agent not to write credentials or secrets into it.

## Compatibility

- This package also ships `.minimax-plugin/plugin.json` for MiniMax Code Desktop. When the package is installed directly from this repository, MiniMax Code loads the portable root `plugin.json` instead of `.minimax-plugin/plugin.json`, so only the `task-handoff` Skill is loaded. The `displayName`, icons, category, and example queries declared in `.minimax-plugin/plugin.json` apply only when the package is consumed through the MiniMax manifest (for example, by the official Marketplace sync).
- No App, MCP server, subagent, or Hook capabilities are declared.

## License

Apache-2.0 — see `LICENSE`.
