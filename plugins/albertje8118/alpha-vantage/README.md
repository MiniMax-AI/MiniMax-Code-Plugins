# Alpha Vantage

Ask about stocks, ETFs, options, forex, crypto, commodities, economic indicators, company fundamentals, market news and sentiment, or US congressional trades and get answers grounded in live Alpha Vantage data — plus an optional interactive dashboard when a chart communicates the result better than a table.

This Plugin connects MiniMax Code to the official Alpha Vantage remote MCP server and ships two Skills:

- `alpha-vantage` — selects the right Alpha Vantage MCP tools, calls them following the plugin's conventions, and reports results with symbol, interval, date range, units, and freshness.
- `alpha-vantage-visualizer` — turns a finished market-data result into one interactive `mavis.widget.v1` dashboard or chart (price with indicators, multi-asset comparison, or earnings and fundamentals) without fetching any data itself.

## Try it

```text
Give me last week's OHLCV data for IBM.
```

```text
Visualize AAPL's earnings surprise trends for the past 4 quarters.
```

## Expected result

For the first prompt, the assistant calls the Alpha Vantage MCP tools (for example `TIME_SERIES_DAILY`) and answers with the actual OHLCV rows for IBM over the last week, stating the symbol, interval, date range, currency and units, and as-of time. It reports only values returned by the tools and never fills gaps from memory or a web search.

For the second prompt, the assistant fetches the earnings data first, states the figures with provenance, then renders one interactive widget — KPI cards plus a chart or table for the requested quarters — with a text fallback if rendering fails. The visualizer never calls Alpha Vantage, invents rows, or exposes credentials.

## Requirements

- **MiniMax Code Desktop** with Plugin support. The visualizer relies on the runtime's `mavis.widget.v1` GenUI renderer; when widget rendering is unavailable, or the data cannot be obtained, the same answer is returned as text. The package contains only manifests, Skills, Markdown and JSON references, and icons — no local executables, scripts, installers, or native binaries.
- **Alpha Vantage account.** The remote MCP server is authorized with OAuth the first time you connect: open the Plugin details for **Alpha Vantage** and complete the Alpha Vantage authorization with your API key there. No API key is stored in this package; never paste a key into chat.
- **Alpha Vantage API plan.** Alpha Vantage offers a free tier with request-rate limits; some endpoints and higher limits require a paid premium plan. When the server reports a rate limit or premium restriction, the assistant reports the exact message and suggests a smaller request instead of retrying in a loop.
- **Supported platforms:** any platform running MiniMax Code Desktop's Plugin runtime (Windows, macOS, Linux). Clients that support remote Streamable HTTP MCP servers with OAuth can also use `mcp.json`.

## Network destinations and data handled

- **Destination:** `https://mcp.alphavantage.co/mcp` (HTTPS, Streamable HTTP with OAuth) — the official Alpha Vantage remote MCP server. OAuth discovery and token requests go to the authorization and token endpoints that server advertises.
- **Data sent:** the tool arguments for the market data you ask about (tickers, date ranges, intervals, indicator names), plus the authorization token for the Alpha Vantage MCP session. The Plugin contains no credentials, headers, or embedded tokens, and it collects no telemetry.
- **Data received:** market data returned by Alpha Vantage (quotes, time series, technical indicators, fundamentals, options, forex, crypto, commodities, economic series, news and sentiment, congressional trades) and any plan or rate-limit messages from the server.
- **Local handling:** results stay in your MiniMax Code session. The visualizer renders inside the conversation widget from data the business Skill already fetched and makes no network requests of its own. Nothing is sent to any destination other than the Alpha Vantage server.
- **Not financial advice:** output is informational and is not personalized investment advice.

## Compatibility note

The package carries two manifests. Installed through MiniMax Code's Plugin track (`.minimax-plugin/plugin.json`), it exposes the display name **Alpha Vantage**, the light and dark icons (`icon.png`, `icon-dark.png`), category **Business**, four example queries, and author **Alpha Vantage**.

A direct install from this GitHub repository loads the portable root `plugin.json` instead. That install exposes only the two Skills and the MCP server: the display name, icons, category, example queries, and the `Alpha Vantage` author declared in the MiniMax manifest do not carry over. In that case authorize the `alpha-vantage` MCP server through your client's own remote MCP OAuth flow.

## License

Apache-2.0. See [LICENSE](LICENSE).
