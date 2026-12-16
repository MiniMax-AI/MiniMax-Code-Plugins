# Plan Usage

English | [简体中文](README.zh-CN.md)

Plan Usage is a MiniMax Code Desktop Extension that shows how much of your **OpenCode Go** and **Zhipu GLM Coding Plan** subscriptions you have used, without leaving the conversation.

## What it does

- **Status band (above the message box):** one compact row for each supported plan added and enabled in MiniMax Code's custom model providers (`custom_provider` in `~/.minimax/config.yaml`), showing used percentages for each quota window:
  - `OpenCode Go` — 5-hour, weekly and monthly windows.
  - `智谱 Coding` — 5-hour token, weekly token and monthly MCP windows.
  - If no supported plan is added (or it is disabled), the band stays hidden.
- **Details pane:** click `详情` in the band to open a side panel with progress bars, used percentages, reset countdowns, and a manual refresh button. The About card lists only the console links for plans you have added.
- **Warnings:** a window at 80% or more shows a `偏高` tag; 100% or more shows `已用尽`.
- **Automatic refresh:** on session start, every 1 minute, after each agent turn (throttled to one refresh per 15 seconds), and on demand from the pane.
- **Interface language:** follows MiniMax Code's language setting. The bundled server reads `config.language` from MiniMax Agent's `minimax-agent-config.json` (falling back to `MAVIS_ELECTRON_LOCALE` and the system locale) and reports `zh` or `en`; the band, pane and messages update on the next refresh.
- **Clear states and retry tolerance:** missing credentials, HTTP errors and network failures are explained in the pane. A failed refresh or provider error is shown only after two consecutive failed refreshes (about two minutes apart), so transient errors do not flash; the last good snapshot stays visible meanwhile, and the failure streak resets on success.

## Example

Try this prompt in a MiniMax Code Desktop conversation, or simply look at the band above the composer:

```text
查看 OpenCode Go 和智谱 Coding Plan 的套餐用量
```

Expected result: the band shows two rows such as `OpenCode Go 5h 2% · 周 13% · 月 85%` and `智谱 Coding 5h 1% · 周 82% · MCP 9%`, with a `偏高` tag when a window is at 80% or above. Clicking **详情** opens the Plan Usage pane, where each window has a progress bar, its used percentage and its reset time.

## Requirements

- MiniMax Code Desktop with Plugin Extension support (the Extension UI runs in Desktop local sessions only).
- Node.js available as `node` on `PATH`: the bundled MCP server `usage-server.mjs` runs as `node ./usage-server.mjs`.
- At least one supported plan added and enabled in MiniMax Code's custom model providers (`custom_provider` in `~/.minimax/config.yaml`), with its local credentials. Only plan types with a usage endpoint are shown (currently OpenCode Go and Zhipu GLM Coding Plan):
  - **OpenCode Go:** the key stored by OpenCode in `~/.local/share/opencode/auth.json` (provider `opencode-go`), the `OPENCODE_GO_API_KEY` environment variable, or the `custom_provider.opencode-go` entry in `~/.minimax/config.yaml`.
  - **Zhipu GLM Coding Plan:** the key from a Zhipu `custom_provider` entry in `~/.minimax/config.yaml` (for example `zhipu-ai-coding-plan`), the `ZHIPU_API_KEY` or `ZAI_API_KEY` environment variables, an OpenCode auth entry such as `zhipu` / `zai` / `zai-coding-plan`, or a Claude Code `~/.claude/settings.json` `ANTHROPIC_AUTH_TOKEN` + `ANTHROPIC_BASE_URL` pair pointing at `bigmodel.cn` or `z.ai`.
- Optional override file: `~/.config/mcode-plan-usage/config.json` with `opencodeGoKey`, `zhipuKey` and `zhipuPlatform` (`"cn"` or `"global"`).

## Supported platforms

- MiniMax Code Desktop on Windows, macOS and Linux (local sessions), with Node.js on `PATH`.
- The main Agent also sees the single MCP tool `get_usage` (no arguments) exposed by this plugin's `plan-usage` server.

## Data and network

- **Reads locally:** OpenCode's `auth.json`, MiniMax Code's `~/.minimax/config.yaml` (`custom_provider` entries), `~/.claude/settings.json`, the optional config file above, related environment variables, and MiniMax Agent's `minimax-agent-config.json` (only `config.language`, to choose the interface language). Credentials stay on this machine.
- **Network destinations:** only the providers' usage endpoints:
  - `https://opencode.ai/zen/go/v1/usage` with `Authorization: Bearer <OpenCode Go key>`.
  - `https://open.bigmodel.cn/api/monitor/usage/quota/limit` (China) or `https://api.z.ai/api/monitor/usage/quota/limit` (Global) with `Authorization: <Zhipu key>`.
- **Returned and displayed:** used percentages, reset times, plan name, and optional MCP usage counters. No conversation content is read or sent, no telemetry is collected, and keys are never logged or kept in extension state.
- **MCP permission:** the bundled server is a local stdio process started by MiniMax Code while the extension is active. `ctx.mcp.call` follows the Agent's permission rules.

## Package layout

```text
plan-usage/
  .minimax-plugin/plugin.json   Extension manifest (hooks and bundled MCP server)
  hooks/hooks.json              "modules": ["./register.tsx"]
  hooks/register.tsx            Band, pane and refresh logic
  hooks/state.ts                Per-session state declaration
  hooks/register.test.tsx       Extension host tests
  usage.mcp.json                Bundled stdio MCP server definition
  usage-server.mjs              Local usage query server (Node.js)
  icon.png, README.md, LICENSE
```

This is a Desktop Extension package: it deliberately has no root `plugin.json`, so MiniMax Code Desktop loads `.minimax-plugin/plugin.json` and its hook module.

## Development and verification

- Run the Desktop `extension test` action with this package folder: all 6 tests pass.
- Run `extension preview` with this package folder in MiniMax Code Desktop to see the band and side panel in a live conversation.
- Run `npm run check` from the repository root.
