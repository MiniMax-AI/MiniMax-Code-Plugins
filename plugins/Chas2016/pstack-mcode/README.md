# pstack-mcode

A MiniMax Code port of [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan (poteto), MIT licensed. It helps coding agents write less but higher quality code: match the task to a rigorous playbook, read a principle before applying it, reproduce before fixing, verify on the real artifact, keep a reviewable decision trail, and optionally show that trail as an audit dashboard.

- Port version: `0.15.52`, based on upstream pstack `0.15.51`.
- What is bundled: 61 Skills (60 ported pstack Skills plus `show-me-your-work-visualizer`), 22 playbooks inside `poteto-mode`, 24 `principle-*` Skills, upstream reference docs, and two subagents (`poteto-agent`, `comment-sicko`) declared in `.minimax-plugin/plugin.json`.
- Port changes are listed in `PORTING.md`; MiniMax Code name mapping is in `docs/harness/minimax-code.md`.

## Try it

```text
用 /poteto-mode 复现并修复这个 bug：先写失败的复现，再用运行时证据验证修复。
```

Expected result: the agent restates the goal and the smallest change that meets it, routes to the Bug fix playbook, reproduces the defect first, fixes the root cause, proves the result on the real artifact, and reports the evidence.

Other example prompts:

```text
用 /architect 先定下跨函数边界的类型与模块结构，再开始写代码。
用 /interrogate 审查当前分支的 diff，只保留能被运行证明的问题。
用 /unslop 清理这段话里的 AI 腔，并保持原意。
```

After `/show-me-your-work` has produced a `decisions.tsv` trail with at least three rows, ask ``把 decisions.tsv 做成决策审计看板`` (Skill `show-me-your-work-visualizer`). It renders a `mavis.widget.v1` dashboard with decision and phase counts, missing-evidence rows, phase distribution, filters, a row inspector, and follow-up prompts for challenging a decision.

Skills are both model-discoverable by their descriptions and invokable by name in MiniMax Code. MiniMax Code has no slash-only flag, so all bundled Skills can be selected from the skill menu or by asking for them.

## Requirements

- MiniMax Code Desktop with Agent Skills support. No account, paid service, or API key is required by the plugin itself.
- Core workflows are Markdown instructions and run in the user's workspace.
- Optional bundled helpers under `skills/*/scripts/` need extra tools only when a Skill invokes them:
  - `skills/show-me-your-work/scripts/log.sh`: Bash.
  - `skills/poteto-mode/scripts/worktree-audit.sh`: Bash, `git`, `jq`, `rg` (optional, for worktree cleanup).
  - `skills/poteto-mode/scripts/watch-pr/`: Node.js/TypeScript tooling and `gh` (optional, for PR babysitting).
  - `skills/statechart/scripts/`: TLA+ TLC and/or Lean 4 toolchains (optional, for formal verification statecharts).
- Supported platforms: macOS and Linux are the primary targets for the optional shell helpers. Skill text is platform-agnostic. Windows users should treat POSIX shell helpers as optional and use the other Skills normally.

## Data and network

- The plugin makes no outbound network requests, runs no telemetry, has no MCP servers, no Apps, and no Hooks.
- No credentials are collected, stored, or embedded.
- Data handled: code, diffs, git and PR metadata in the user's workspace. Skills follow the agent's own tools for GitHub CLI or git operations the user asks for. `recall`, `automate-me`, and `show-me-your-work` may read local MiniMax Code session transcripts under `~/.minimax/v2/sessions/` when the user asks them to; they do not upload them. The optional `show-me-your-work-visualizer` Widget renders only the local `decisions.tsv` data it is given and its `sendPrompt` buttons send a user-triggered follow-up message inside MiniMax Code only.
- `docs/guide/` is upstream pstack documentation kept for reference. Where it mentions Cursor UI, `docs/harness/minimax-code.md` and the inline port notes describe MiniMax Code behavior.

## Compatibility with direct installs from this repository

This package keeps both manifests:

- `.minimax-plugin/plugin.json` is the MiniMax local plugin manifest. It declares the 61 Skills, the two subagents (`pstack-mcode:poteto-agent`, `pstack-mcode:comment-sicko`), icons, category, and example queries.
- `plugin.json` at the package root is the portable Agent Plugins 1.0 manifest used by this community repository.

MiniMax Code loads a valid root `plugin.json` instead of `.minimax-plugin/plugin.json`. People who install the package directly from GitHub therefore get only the Skills (there are no MCP servers in this plugin). The two subagents, icons, category, display name, and example-query declarations apply only through the MiniMax manifest, not through the root manifest. No platform accepts `submitForm`; the optional visualizer uses only local interactions and `sendPrompt`.

## Attribution and license

MIT. Original pstack Copyright (c) 2026 Lauren Tan, licensed under MIT; see `LICENSE`. Port to MiniMax Code, adapter changes, and `show-me-your-work-visualizer` are local modifications by the contributor under the same license. The visualizer's bundled GenUI foundation is forked from `minimax/genui-widget@mavis.widget.v1`; provenance and digest are recorded in `skills/show-me-your-work-visualizer/genui.json`.
