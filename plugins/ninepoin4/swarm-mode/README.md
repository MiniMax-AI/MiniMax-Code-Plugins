# Swarm Mode · Swarm 模式

A community Plugin for MiniMax Code. 一个面向 MiniMax Code 的社区插件。

## English

Swarm Mode turns one MiniMax Code conversation into a small agent team. A coordinator creates a shared team board, splits the work into tasks, then dispatches teammates who claim tasks on their own, talk to each other on the shared message board, and get checked by an independent verifier. Teammates can be independent sessions with their own context, or Plugin subagents when sessions are unavailable. The MCP server also serves a local read-only board on `127.0.0.1` while its process is running, with a message feed that includes private messages, and in MiniMax Code Desktop the coordinator can render an interactive team brief inside the chat.

### Try it

```text
/swarm 组织一个团队排查这个性能问题
```

Another prompt: `用 swarm 模式帮我完成这次跨模块重构，并让 verifier 独立验证`

### Expected result

- A team with a message board, a task board, and a local board link.
- Teammates that claim tasks, post progress, hand off work, and report blockers.
- Write-scope overlap warnings when two unfinished tasks touch the same files.
- An independent verification report and a final summary with remaining risks.

### Requirements

- Node.js 20 or newer, with `node` on PATH (used by the bundled stdio MCP server).
- No account, API key, or paid service.
- Windows, macOS, and Linux.

### Data and network

- Everything runs locally. Team state is an append-only JSONL log under the OS temp directory (`mcode-swarm`, overridable with `SWARM_STATE_DIR`).
- The optional read-only board listens on `127.0.0.1` only while an MCP server process lives. Its port is saved under the state directory and reused on later opens, so reopening the board after a restart usually returns the same address; if the old process is still serving, that board is reused directly.
- No outbound network requests and no telemetry.

### Compatibility note

This package ships both a portable root `plugin.json` (used when installing directly from this repository) and a MiniMax manifest at `.minimax-plugin/plugin.json` (used by MiniMax Code Desktop). Direct installs from this repository load only the three Skills (`swarm-mode`, `swarm-teammate`, `swarm-mode-visualizer`) and the `swarmboard` MCP server. The two subagents (`swarm-worker`, `swarm-verifier`), the icons, category, and example queries are declared only in the MiniMax manifest and apply when the Plugin is installed through MiniMax Code Desktop.

## 中文

Swarm 模式把一次对话扩展成一个小型智能体集群。协调者创建共享的团队看板，把任务拆开，再派发队友。队友在共享任务板上自主认领任务，在消息板上直接交流进展与交接，并接受独立验证员的对抗式复核。队友默认为带独立上下文的会话，无法使用会话时降级为插件子代理。MCP 服务在进程存活期间还会在 `127.0.0.1` 上提供本机只读看板，消息流包含私信页签；在 MiniMax Code Desktop 中，协调者可以在对话里渲染一张交互式集群简报。

### 试一试

```text
/swarm 组织一个团队排查这个性能问题
```

其他提示词：`用 swarm 模式帮我完成这次跨模块重构，并让 verifier 独立验证`

### 预期结果

- 得到一个带消息板、任务板和本机看板链接的团队。
- 队友认领任务、在消息板同步进展、完成交接并上报阻塞。
- 两个未完成任务写入范围重叠时给出告警。
- 出一份独立验证结论，以及包含遗留风险的最终汇报。

### 依赖

- Node.js 20 或更高版本，且 PATH 中可用 `node`（内置 stdio MCP 服务依赖它）。
- 不需要账号、API key 或付费服务。
- 支持 Windows、macOS 与 Linux。

### 数据与网络

- 全部在本地运行。团队状态是系统临时目录下的追加式 JSONL 日志（目录名 `mcode-swarm`，可用 `SWARM_STATE_DIR` 覆盖）。
- 可选的只读看板只在本机 `127.0.0.1` 监听，随 MCP 进程存活。端口会记录在状态目录并在下次打开时优先沿用，进程重启后重新打开通常仍是同一地址；旧进程仍在服务时直接复用它。
- 无外发网络请求，无遥测。

### 兼容说明

本包同时带有可移植根清单 `plugin.json`（从本仓库直接安装时使用）与 MiniMax 清单 `.minimax-plugin/plugin.json`（MiniMax Code Desktop 使用）。直接从本仓库安装时只加载三个 Skill（`swarm-mode`、`swarm-teammate`、`swarm-mode-visualizer`）与 `swarmboard` MCP 服务；两个子代理（`swarm-worker`、`swarm-verifier`）、图标、分类与示例查询只在 MiniMax 清单中声明，需通过 MiniMax Code Desktop 安装才会生效。

在较小规模的任务中正常跑通。
