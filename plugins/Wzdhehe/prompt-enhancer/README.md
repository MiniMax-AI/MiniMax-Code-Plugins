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
version into the message box — nothing is sent until you press Enter. Press **换一版** to generate a
noticeably different version, or add items under **补充信息** and press **重试** to merge them into
a new version.

## Features

- **Status band** (`above-prompt` site), two compact rows: the prompt input spans the full band
  width on its own row (one line collapsed, six lines when expanded), and the second row shows the
  name 提示词增强 on the left with **清空** (when the input is not empty), **展开 / 收起** (for long
  prompts), **填入输入框** (while the band still holds the prompt that was enhanced),
  **打开面板 / 关闭面板**, and the main **增强 / 换一版 / 重试** button on the right (a spinner while
  a request runs). The buttons never squeeze the input.
- **Long prompts**: when the input is longer than 40 characters or contains a line break, an
  **展开** button switches the band input to a six-line editor (it scrolls inside); **收起** returns
  it to one line. Clearing the input collapses it again.
- **Side panel** (`pane` site, id `enhancer`, tab title 提示词增强): the original prompt, the
  enhanced Markdown result, version buttons (第 N 版) with the selected version highlighted,
  **填入输入框**, and the **补充信息** list.
- **Iterate on a result**: add, edit, or delete supplement items, then press **重试** in the panel
  to regenerate from the last version plus the supplements. Each successful run adds one version;
  a failed run keeps the previous versions and shows the error.
- **Task switching**: editing the status band to a different prompt and pressing **增强** starts a
  new task and resets the version history and supplements. The clear button resets everything for
  the current session and discards any in-flight result.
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
hooks/register.test.tsx       21 host-run tests
icon.png
```

Run the tests with the Desktop `extension` tool (`action: "test"`, `sourcePath` set to this
folder); the same suite runs against the developer copy inside MiniMax Code. By design the package
contains no `package.json`, lockfile, or `node_modules`.

## Ownership and license

Copyright (c) 2026 Wzdhehe. MIT licensed; see [LICENSE](LICENSE). This is a community plugin
maintained by Wzdhehe, not an official MiniMax plugin. Community or Marketplace availability
depends on review and does not imply endorsement.
