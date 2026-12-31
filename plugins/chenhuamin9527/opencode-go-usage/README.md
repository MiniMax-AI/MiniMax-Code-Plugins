# OpenCode Go Usage

English | [简体中文](README.zh-CN.md)

A MiniMax Code Desktop plugin extension that keeps your OpenCode Go subscription usage visible above the composer and shows a monthly usage trend chart with an end-of-cycle forecast.

> Unofficial community plugin. Not affiliated with or endorsed by OpenCode or MiniMax. "OpenCode Go" is a separate paid subscription provided by OpenCode.

## Features

- **Composer status band** — shows `OpenCode Go`, a small ring gauge for the tightest window, and `5h x% · week x% · month x%`. A warning tag appears only when usage is high (70%+), near the limit, exhausted, stale, or failing. A plain details button opens the side panel; a refresh button fetches new data immediately. A trailing × hides the band for the current conversation (new conversations show it again); run `/opencode-go show` to restore it.
- **Details panel** — shows the monthly usage headline and linear forecast ("at the current pace, it will reach x%"), an SVG line chart (recorded usage in green, forecast in orange dashed, 100% limit in grey dashed), daily average, and the 5-hour / weekly / monthly windows with reset times.
- **Auto refresh** — every 5 minutes while MiniMax Code is running; manual refresh via the band icon, the panel button, or `/opencode-go refresh`.
- **Slash command** — `/opencode-go` prints a text status report; `/opencode-go refresh` forces a refresh; `/opencode-go hide` and `/opencode-go show` hide or restore the band in the current conversation; `/opencode-go help` shows usage.
- **MCP tool** — the bundled `opencode-go-usage` server exposes `get_usage` (read-only), so the agent can answer questions about your quota.

## Example

Prompt:

> 看一下我的 OpenCode Go 套餐 5 小时、每周和每月额度

Expected result: the agent calls `opencode-go-usage/get_usage` and reports the three windows (5-hour rolling, weekly, monthly) with their percentages; the status band and details panel show the same readings. The interface text is in Chinese.

## Requirements

- MiniMax Code Desktop with Plugin Extension support.
- Node.js 18 or newer on `PATH` (the bundled MCP server is a dependency-free Node.js ESM script).
- An OpenCode Go subscription and API key. OpenCode Go is a paid service from OpenCode; this plugin does not provide or include access to it.

## Install

1. Copy this folder to the MiniMax Code data directory under `plugins/opencode-go-usage/` (the data directory is usually `~/.minimax` unless customized in MiniMax Code; on Windows `%USERPROFILE%\.minimax`), or use Plugin Marketplace → Create → Import from Git repository with this folder's URL.
2. Restart MiniMax Code if the plugin does not appear; it is enabled by default as a local plugin.
3. Make sure Node.js is on `PATH` and that an OpenCode Go API key is available (see below).

### Credentials

The plugin reads the OpenCode Go API key from the first available source:

1. Environment variable `OPENCODE_GO_API_KEY`, then `OPENCODE_API_KEY`.
2. `$XDG_DATA_HOME/opencode/auth.json`, then `~/.local/share/opencode/auth.json` (the file created by OpenCode login; the `opencode-go` or `opencode` entry is used).

Keep the plugin package free of secrets; never commit your `auth.json`.

## Privacy and data

- **Network destinations**: the bundled MCP server sends a `GET` request with `Authorization: Bearer <key>` only to `https://opencode.ai/zen/go/v1/usage`. Clicking "OpenCode Console" opens `https://opencode.ai/console` in your browser. No other hosts, telemetry, or analytics are used.
- **Credentials**: the key is read on this machine, used only for the request above, and is never written to disk, logged, or returned by the MCP tool.
- **Local data**: MiniMax Code's plugin store keeps monthly percentage samples (for the current reset cycle, up to 400 points, key `monthly-history.v1`) to draw the local trend. No usage data leaves the machine except the usage request to OpenCode.
- **Forecast**: the forecast line is a local linear extrapolation from the current reading and elapsed days in the cycle (`current % × cycle days / elapsed days`). OpenCode's usage endpoint has no historical data, so the chart history accumulates from local refreshes; if the earlier part of the cycle was not recorded, a dashed estimated segment is shown.

## Compatibility

This package is a MiniMax Code Desktop **Plugin Extension** plus a bundled MCP server. The status band, details panel, `/opencode-go` command, auto refresh, icon/category and example queries require the Desktop extension runtime (`.minimax-plugin/plugin.json`). The bundled MCP server exposes the `get_usage` tool when the package is loaded through the MiniMax manifest. Keep the package root free of a `plugin.json`: MiniMax Code Desktop gives a root `plugin.json` precedence and would stop loading the extension module.

## Package layout

```
.minimax-plugin/plugin.json        # MiniMax Code manifest
hooks/hooks.json                   # declares ./register.tsx
hooks/register.tsx                 # status band, details pane, command, refresh flow
hooks/state.ts                     # session state schema
hooks/trend.ts                     # forecast math, monthly history sampling, SVG chart
hooks/register.test.tsx            # extension tests
opencode-go-usage.mcp.json         # bundled stdio MCP server declaration
opencode-go-usage-server.mjs       # dependency-free MCP server (get_usage)
icon.png                           # plugin icon
tsconfig.json                      # editor types (generated by MiniMax Code)
```

## Development

Open this folder in MiniMax Code Desktop and use its extension tooling (`extension` actions `test` / `preview`, or the Desktop extension runner); the runner picks up `hooks/*.test.tsx`. The package has no build step, npm dependencies, or installer scripts. The MCP server is a stdio JSON-RPC process: run `node opencode-go-usage-server.mjs` and send `initialize`, `tools/list`, and `tools/call` lines to smoke-test it.

Tests cover the band summary and details button, pane windows and chart, forecast math, history sampling and reset, SVG chart markers, refresh failure and expired-key handling, and the `/opencode-go` command.

## License

[Apache-2.0](LICENSE)
