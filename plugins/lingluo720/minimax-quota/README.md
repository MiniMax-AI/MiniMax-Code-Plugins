# MiniMax Quota

> Check how much MiniMax quota is left without leaving MiniMax Code.

Checking MiniMax quota usually means leaving the editor for the web console. This Plugin lets the agent
answer directly: how much of the M Plan / Token Plan 5-hour and weekly windows is used, when each
window resets, and what the pay-as-you-go wallet holds.

## Try it

```text
查一下我的 MiniMax 剩余额度
```

Expected result: the agent calls `get_minimax_plan_usage` and reports the used and remaining percentage
of the 5-hour and weekly windows, each window's status, and its reset time. When an Admin Key is also
configured, `get_minimax_wallet_balance` reports the available amount, cash balance, general vouchers,
overdraft limit and owed amount of the pay-as-you-go wallet.

## Capabilities

- `get_minimax_plan_usage` — M Plan / Token Plan quota: used and remaining percentage, status and reset
  time of the 5-hour and weekly windows. Requires a subscription key.
- `get_minimax_wallet_balance` — pay-as-you-go wallet: available amount, cash, general vouchers,
  overdraft limit and owed amount. Requires an Admin Key.
- `minimax-quota` Skill — tells the agent which tool to use and how to read the result, and never to
  ask for a key in the conversation.

Both tools are read-only and free to call. They try the China site first and the global site second;
pass `region` (`cn`, `global` or `auto`) or set `MINIMAX_REGION` to pin one.

## Requirements

- Node.js 18 or newer on `PATH`. The MCP server uses only Node.js standard-library modules.
- A MiniMax subscription key (M Plan / Token Plan) for plan usage. It is not the same as a
  pay-as-you-go API key.
- An Admin Key for the wallet balance. The Admin API is an invite-only beta; contact MiniMax sales to
  enable it. A subscription key or a normal pay-as-you-go API key cannot read the wallet balance.
- Windows, macOS or Linux. `scripts/query-plan.cmd` is a Windows-only convenience wrapper; the MCP
  server and the other scripts are portable.

## Setup

The tools read keys in this order:

1. Environment variables `MINIMAX_API_KEY` (subscription key) and `MINIMAX_ADMIN_API_KEY` (Admin Key).
2. A key file at `~/.minimax-quota/keys.env`, or the path in `MINIMAX_QUOTA_KEY_FILE`. The file uses
   `NAME=value` lines.

To create the key file, run `node scripts/save-key.mjs` in a terminal and paste the keys when prompted;
the input is not echoed. The script verifies each key right away.

The other scripts are optional: `node scripts/query-quota.mjs plan|wallet|all` prints the same result in
a terminal, and `scripts/query-plan.cmd` on Windows runs the plan query with a double-click.

## Data and network

- Each tool call sends one `GET` request with the key in an `Authorization: Bearer` header to
  `https://api.minimax.cn` or `https://api.minimax.io`. No other host is contacted and no telemetry is
  collected.
- The response contains quota percentages, reset times and wallet amounts. Nothing is written back to
  MiniMax.
- Keys stay on the machine: in the environment, or in the key file when you run the setup script.

## Compatibility

Installing this package directly from GitHub provides the Skill and the MCP server. The display name,
icons, category and example queries are declared in `.minimax-plugin/plugin.json` and apply only when
the package is installed as a MiniMax local plugin, for example through the community sync to the
Marketplace.

## License

Apache-2.0. See [LICENSE](LICENSE).
