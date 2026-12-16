# AIT Server

Connect MiniMax Code to an AIT server and manage the workspaces and agents running there.

## The problem

AIT (https://aitapp.cn) runs workspaces, agents, scripts, terminals, schedules and heartbeats on
a remote server. Without this Plugin you have to open the AIT app to see what is running, what is
idle and what needs a decision. This Plugin adds the AIT remote MCP server plus an operating
guide, so you can inspect and manage all of it from a MiniMax Code conversation.

## Try it

```text
列出 AIT 上所有 workspaces 和正在运行的 agents
```

Expected result: the agent lists every workspace on your AIT server with the agents in it, their
status, mode and last activity, and summarizes how many are running, idle or failing.

More example prompts:

```text
查看某个 workspace 里有哪些 agent 在跑、当前状态如何
把 AIT 上空闲的 agent 停掉（先给我确认清单）
查看 AIT 的定时任务和心跳，并汇报最近运行情况
帮我看看 AIT 上有哪些待审批的权限请求
```

Destructive or interrupting operations (kill, archive, cancel, delete, sending keys to a terminal,
answering a permission request) are never executed silently: the agent lists the targets and the
impact first and waits for your explicit confirmation.

## Requirements

- MiniMax Code with MCP support.
- An AIT account that can reach `https://aitapp.cn/mcp`.
- One-time authorization in the browser. The package ships no credentials; the host runtime keeps
  the OAuth tokens.
- No local executable, runtime or paid service is required, because the MCP server is remote.
- Supported platforms: macOS, Windows and Linux. Nothing platform-specific is bundled.

## Data and network

- Network destination: `https://aitapp.cn/mcp` over HTTPS.
- Data handled: tool calls to your own AIT server. Read-only queries return workspace, agent,
  script, terminal, schedule, heartbeat, permission, provider and usage data; management calls
  change that server's state only after you confirm.
- The Plugin contains no telemetry, no installer, no native binary and no credential.

## Compatibility

Installed directly from this repository, MiniMax Code loads the portable `plugin.json` and gets
the Skill `ait-server-ops` and the `ait` MCP server. The `displayName`, `icon`, `darkIcon`,
`category` and `exampleQueries` declared in `.minimax-plugin/plugin.json` apply only when the
package is installed as a MiniMax Code Desktop Plugin.
