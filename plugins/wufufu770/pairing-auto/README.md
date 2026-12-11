# Pairing Auto

> Route each stage of a task to the right model and thinking effort, and hand work to the right subagent.

## What this Plugin does

The Skill `model-pairing-router` teaches the agent to judge which stage a task is in — plan, survey,
implement, review, wrap-up — and to pick a model plus thinking-effort combination for that stage.
It also covers four things the desktop does not provide on its own:

- a handover note template for stage boundaries, so a long conversation can be continued in a new session;
- a decision ledger, so a settled decision is not asked again in a later review;
- rework triggers, so a task that keeps failing gets escalated instead of retried;
- a failure fallback, so an unavailable pinned model is not retried blindly.

Before any main-session switch of model, thinking effort, or context window, the Skill runs a cache and
context gate. The usable window after the switch is `min(current window, target window)` and must be
stated. The agent cannot read the used context length or the cache state, so it asks the user or uses
the session's `compressed` flag; when a switch would force a compaction it only advises and lets the
user choose. The gate applies to the main session only — delegating to a subagent is not affected. The
switch is stored per session in the plugin's state file as `cacheGuard` (`on` / `off`).

The four bundled subagents carry a default model and thinking effort in their definitions, and a
delegation may override `model` and `effort` per task; the hook then only states the default and does
not rewrite the delegation. When no existing role fits, the agent can add a specialized subagent to the
package (a new `agents/<name>.md`, listed in the manifest) with the model and effort the task needs.
Built-in subagents and other custom agents are never given an explicit model, so the desktop Auto rule
keeps working.

The bundled MiniMax manifest additionally declares four subagents and three hooks; see the
compatibility note below.

## Try it

Copy this prompt into a MiniMax Code conversation:

```text
用搭配自动化判断现在该用哪个模型和思考程度
```

English meaning: "Use pairing-auto to judge which model and thinking effort I should use right now."

More example prompts:

```text
这个任务进入实现阶段了，主会话该切到什么模型
把目前的结论整理成交接说明，我要开新会话
同一个问题修了两轮还没过，该找谁把关
```

## Expected result

The agent answers with one line per field: the stage it judges, the main-session model and thinking
effort for that stage, a one-line manual instruction for anything only the user can change in the model
picker, and which subagent to delegate to when one is useful. It does not switch models silently: the
default switch mode is "advise only".

## Requirements

- MiniMax Code with plugin support.
- No account, no paid service, no API key.
- The three hook scripts need Node.js on PATH. They run only when the package is installed as a local
  MiniMax Code plugin; see the compatibility note.

## Supported platforms

Windows, macOS and Linux. The hook scripts are plain Node.js ESM with no native dependencies.

## Data and network

- No network access and no telemetry.
- No credentials are read or stored.
- When the hooks run, they read and write only the plugin's own data directory: a small state file
  (switch mode, cache-gate switch and decision ledger) and a per-session prompt counter.

## What this Plugin does NOT do

- It does not set the main session's thinking effort, context window, or thinking toggle. There is no
  automation interface for those, so it prints a one-line manual instruction instead.
- It does not claim a cache hit or a quota saving: it cannot read the cache state.
- It does not replace the desktop advisor. Use the advisor when a check needs the full conversation.
- It does not override the desktop Auto rule for built-in subagents; it only advises.

## Compatibility note

Installed directly from this repository, MiniMax Code loads **only the Skill**. The four subagents, the
three hooks, the icons, the category, and the example queries are declared in
`.minimax-plugin/plugin.json` and take effect only when the package is installed as a local MiniMax
Code plugin. The repository documentation also states that hooks and custom agents are not advertised
Agent Plugin capabilities.
