# Stock Ticker (股票行情条)

Keep an eye on the market without leaving the conversation. This Plugin shows a
live ticker band directly above the chat input box with the price and change of
the symbols you follow, and it ships an MCP server so the Agent can answer
one-off quote questions on demand.

The band refreshes on a timer, the symbol list and the displayed indicators are
configurable in a side panel, and the configuration is stored per user, so it
survives a new session. A-share, Hong Kong, US and index instruments are
supported.

## Try it

Open the ticker panel from the band above the prompt box, add the symbols you
follow, and pick the indicators you want to see. Then ask the Agent a quote
question:

```text
帮我查一下贵州茅台和腾讯现在的股价和涨跌幅
```

Expected result: a short report with the latest price, the change amount and the
change percentage for 贵州茅台 and 腾讯控股, each labelled with its market. The
same information stays visible in the band above the input box.

An English prompt works too:

```text
Look up the current price and change for 600519 and AAPL
```

## Requirements

- MiniMax Code Desktop with Plugin Extension support for the ticker band and the
  side panel. The `stock-quote` Skill and the `stock-quote` MCP server work in
  any MiniMax Code client that supports Skills and MCP servers.
- Node.js 18 or newer on `PATH` for the MCP server. It uses the built-in
  `fetch` and has no npm dependencies.
- No account, no API key, no login, and no paid service.
- Windows, macOS, and Linux are supported.

## Configuration

The side panel opens from the band above the prompt box.

- **Symbols** — add a symbol by code or Chinese name. `600519`, `000001`,
  `00700`, and `AAPL` are accepted, as are prefixed forms such as `sh600519`,
  `sz000001`, `hk00700`, and `usAAPL`, and Chinese names such as `贵州茅台`.
- **Indicators** — price and change percentage are always available; open, high,
  low, previous close, volume, turnover, turnover rate, amplitude, volume ratio,
  P/E, P/B, and market cap can be switched on.
- **Refresh interval** — 5, 10, 30, or 60 seconds.
- **Colour scheme** — red for rising and green for falling (the A-share
  convention) or the reverse.
- **Band controls** — refresh and settings are icon-only buttons at the end of
  the row to keep the band compact. The trailing × hides the band; while it is
  hidden, a small 股票行情 label stays docked just above the input box. Rest the
  pointer on that label for five seconds to show the band again. Hiding lasts
  for the current session and is not persisted, so a new session starts with
  the band visible.

The default watchlist contains 贵州茅台, 平安银行, and 沪深300 so the band shows
real data as soon as the Plugin is enabled.

## Tools

The bundled `stock-quote` MCP server exposes two tools.

| Tool | Purpose |
| --- | --- |
| `get_quote(codes)` | Quotes for one or more symbols, batched into a single request. Accepts codes, prefixed codes, and Chinese names. |
| `search_stock(query)` | Resolves a code or Chinese name to its market identifier, for ambiguous codes such as `000001` (平安银行 and 上证指数). |

Each quote reports the price, change amount, change percentage, open, high, low,
previous close, volume, turnover, amplitude, turnover rate, P/E, P/B, volume
ratio, market capitalisation, 60-day change, and year-to-date change.

## Data and network

- Quotes are read from the public East Money endpoints
  `https://push2.eastmoney.com` and `https://searchapi.eastmoney.com`.
- The only data sent is the symbol the user typed: a code or a name, which
  leaves the device as an HTTPS query parameter so the service can resolve it.
  No account identifier, no conversation content, and no personal data is sent.
- The ticker band polls on the configured interval; the MCP tools fetch on
  demand.
- The Plugin contains no telemetry, no analytics, no installer, and no native
  binary.

## Compatibility

This is a MiniMax Code Desktop Plugin Extension. The Desktop host loads
`.minimax-plugin/plugin.json`, which points to the module list in
`hooks/hooks.json`. Keep the package root free of `plugin.json` so Desktop can
load the Extension manifest.

The Skill and the MCP server are declared in the same MiniMax manifest, so they
are picked up by the community Marketplace sync. The icons, the category, and
the example queries are MiniMax Desktop declarations and apply to Desktop and
the Marketplace catalog.

## Tests

`hooks/register.test.tsx` runs inside the Desktop Extension host:

```bash
extension test --source-path plugins/xiaobinger/stock-ticker
```

## License

Apache-2.0. See [LICENSE](LICENSE).
