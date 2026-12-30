**English** | [中文](README.zh-CN.md)

# Prompt Enhancer

A MiniMax Code Desktop plugin extension that turns a short, casual prompt into a structured task
brief. Type an idea in the status band above the composer, press **增强** (Enhance), and read the
expanded prompt in the **提示词增强** side panel. Keep the versions you like, refine them with extra
requirements, and fill the chosen version into the message box when you are ready.

## Try it

Type this in the status band above the composer and press **增强**:

```text
把「做一个动画介绍中国古代史」补全成结构化任务说明
```

Expected result: the **提示词增强** tab opens in the side panel with a Markdown task brief (for
example 目标 / 背景与约束 / 交付物 / 验收标准) saved as **第 1 版**. Press **填入输入框** to copy that
version into the message box — nothing is sent until you press Enter. Press **增强** again (or
**重试** in the panel) to generate a noticeably different version, or add items under **补充信息**
and press **重试** to merge them into a new version.

## Features

- **Status band** (`above-prompt` site): a single row with the short-prompt input (it fills the
  remaining width), the **增强** button (a spinner while a request runs), and **打开面板**.
- **Side panel** (`pane` site, id `enhancer`, tab title 提示词增强): **原始提示词** is an editable
  multiline field synced with the band input, with **展开 / 收起** for long prompts and **清空** to
  reset the task; the panel also has **关闭面板**, the enhanced Markdown result, version buttons
  (第 N 版) with the selected version highlighted, **填入输入框**, and the **补充信息** list with
  **重试**.
- **Long prompts**: when the prompt is longer than 40 characters or contains a line break, the
  panel's 原始提示词 field shows **展开** to switch to a 10-line editor (3 lines collapsed, 1 line
  for short prompts); **收起** returns it to 3 lines. Clearing the prompt collapses it again.
- **Iterate on a result**: add, edit, or delete supplement items, then press **重试** in the panel
  to regenerate from the last version plus the supplements. Each successful run adds one version;
  a failed run keeps the previous versions and shows the error.
- **Task switching**: editing the prompt (in the band or in the panel's 原始提示词 field, they stay
  in sync) to a different prompt and pressing **增强** starts a new task and resets the version
  history and supplements. **清空** in the panel resets everything for the current session and
  discards any in-flight result.
- **Session state only**: everything lives in the session state of the current conversation; a new
  conversation starts empty.

## Requirements

- MiniMax Code Desktop with Plugin Extension support, running in a local main-window conversation.
  Extensions run only in the desktop app on the computer where they are installed.
- The current session model: each enhance request calls `ctx.model.complete` once with the session
  model (requests up to 16000 output tokens, capped by the host at the model's own output limit;
  180 s timeout) and uses your account's model quota.
- No extra executables, MCP servers, API keys, or accounts are required.

## Network and data

- No `ctx.http.fetch` requests and no external HTTP endpoints.
- The prompt you type, the previous enhanced version, and your supplement items are sent to the
  model provider configured for the current session through `ctx.model.complete` — the same model
  your conversation already uses.
- Input, versions, and supplements stay in the conversation's session state; they are not written
  to disk, not shared across conversations, and not sent anywhere else.
- No telemetry, no credentials, no MCP tools.

## Install

- **From the community repository** (after the plugin is accepted there): open Plugins → Create →
  under Plugins choose “从 Git 仓库导入” and paste
  `https://github.com/MiniMax-AI/MiniMax-Code-Plugins/tree/main/plugins/Wzdhehe/prompt-enhancer`.
- **From this repository**: clone it, copy the package directory (everything except `.git`) to
  `<dataDir>/plugins/prompt-enhancer/`, then enable the plugin in Plugins. Alternatively ask the
  Agent to run the Desktop `extension` tool `test` / `preview` with this folder as `sourcePath`.

The package root intentionally has no `plugin.json`: Desktop reads `.minimax-plugin/plugin.json`,
whose `hooks` entry points to `hooks/hooks.json` (`{ "modules": ["./register.tsx"] }`).

## Package layout

```text
.minimax-plugin/plugin.json   extension manifest
hooks/hooks.json              declares the extension module
hooks/register.tsx            above-prompt band and side panel
hooks/state.ts                session state shape
hooks/register.test.tsx       22 host-run tests
icon.png
```

Run the tests with the Desktop `extension` tool (`action: "test"`, `sourcePath` set to this
folder); the same suite runs against the developer copy inside MiniMax Code. By design the package
contains no `package.json`, lockfile, or `node_modules`.

## Ownership and license

Copyright (c) 2026 Wzdhehe. MIT licensed; see [LICENSE](LICENSE). This is a community plugin
maintained by Wzdhehe, not an official MiniMax plugin. Community or Marketplace availability
depends on review and does not imply endorsement.
