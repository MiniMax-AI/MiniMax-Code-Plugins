# MiniMax Quota

See how much of your MiniMax Coding Plan / M Plan quota is left without leaving MiniMax Code:
the remaining percentage of the 5-hour window and of the weekly quota, plus when each window
resets.

## Try it

```text
我的 MiniMax 5 小时额度和周额度还剩多少？
```

(English: "How much of my MiniMax 5-hour quota and weekly quota is left?")

Expected result: the agent calls the `get_quota` tool of the bundled `quota` MCP server and
reports the numbers, for example "5-hour window 61% left (resets in about 40 min); weekly quota
unlimited (resets in about 6 d 14 h)".

When the folder is installed as a local MiniMax Code plugin, the same numbers also appear in a
status band above the message box, with a details pane (progress bars, reset times, other models,
data source) and a `/quota` command that prints a one-line summary.

## Requirements

- Node.js 18 or newer on `PATH`. The MCP server starts `node ./quota-server.mjs` and uses the
  global `fetch`.
- A MiniMax Coding Plan / M Plan subscription and its API key. The subscription is a paid plan;
  the key normally starts with `sk-cp-`.
- The key is read at run time, in this order: `MINIMAX_QUOTA_API_KEY`, `MINIMAX_API_KEY`,
  `MINIMAX_CODING_API_KEY`, then the `apiKey` value of a MiniMax Code `config.yaml` in the
  user's home directory. No key is stored in this package and none is ever printed.
- Platforms: Windows, macOS and Linux for the MCP server. The status band and the details pane
  need the MiniMax Code desktop app.

## Data and network

- Sends the API key in an `Authorization: Bearer` header to
  `https://api.minimax.cn/v1/api/openplatform/coding_plan/remains`, and falls back to
  `https://www.minimax.cn/v1/api/openplatform/coding_plan/remains` when the first endpoint fails.
- Receives the quota windows of the account: remaining percentage, status, start time and end
  time per model group.
- Nothing else leaves the machine: no telemetry, no third-party service, no local log file. The
  server keeps the last answer in memory for 30 seconds.

## What you get from each manifest

- Portable Agent Plugins manifest (root `plugin.json` and `mcp.json`): the `quota` MCP server
  only. This is what a direct install from this repository loads.
- MiniMax manifest (`.minimax-plugin/plugin.json` with `hooks/`, icons and `quota.mcp.json`):
  additionally the status band above the prompt, the details pane, the `/quota` command, the icon,
  the category and the example query. Installing the folder as a local MiniMax Code plugin uses
  this manifest; the band is a desktop extension layer and is not part of the portable Agent
  Plugins subset.

## Files

- `quota-server.mjs`: dependency-free stdio MCP server with one tool, `get_quota`.
- `hooks/`: the desktop extension layer (status band, details pane, `/quota`) and its tests.
- `quota.mcp.json`, `.minimax-plugin/plugin.json`: the MiniMax manifest and its MCP declaration.
- `plugin.json`, `mcp.json`: the portable manifest and MCP declaration.
