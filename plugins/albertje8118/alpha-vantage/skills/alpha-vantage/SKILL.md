---
name: alpha-vantage
description: Fetch and interpret financial market data through the Alpha Vantage MCP server. Use when the user asks for stock quotes or OHLCV history, technical indicators, company fundamentals, earnings, options, forex, crypto, commodities, economic indicators, market news and sentiment, top gainers/losers, insider or institutional activity, or US congressional trades.
---

# Alpha Vantage Market Data

Use the Alpha Vantage MCP tools for every market-data question instead of answering from prior knowledge or a web search. The remote server exposes Alpha Vantage API functions directly as MCP tools named in UPPER_SNAKE_CASE.

## Connection and availability

- The plugin connects to `https://mcp.alphavantage.co/mcp` over Streamable HTTP with OAuth. No API key lives in the plugin package.
- If the Alpha Vantage tools are missing or a call returns an authentication error, stop and tell the user to sign in: open the plugin details for **Alpha Vantage** (`minimax://plugin/details?name=alpha-vantage`) and complete the Alpha Vantage authorization with their API key. Never ask for or paste the key in chat, and never switch to an `?apikey=` URL.
- Trust each tool's live input schema when it differs from the examples below; discovered tools and parameters are authoritative.

## Calling conventions

- Call tools by their exact uppercase name with named arguments, for example `TIME_SERIES_DAILY(symbol="IBM", outputsize="compact")`.
- Use uppercase ticker symbols, ISO dates (`YYYY-MM-DD`), and the interval values the schema accepts (for example `1min`, `5min`, `15min`, `30min`, `60min`, `daily`, `weekly`, `monthly`).
- Resolve an unknown company or ticker with `SYMBOL_SEARCH` before requesting data.
- Use `outputsize="compact"` for roughly the latest 100 data points and reserve `full` for long histories. Prefer `datatype="json"` unless the user wants a CSV file.
- Large responses can come back as a short preview or download reference instead of the full dataset. Pass `return_full_data=true` only when the complete payload is genuinely needed inline.
- Alpha Vantage enforces plan-based request limits. If a response reports a rate limit or premium restriction, stop retrying, report the exact message, and suggest a smaller or fewer requests instead of looping.
- Verify connectivity with `PING` (returns `pong`) when the user asks to test the connection.

## Tool selection map

| User need | Tools to start with |
| --- | --- |
| Quotes and price history | `GLOBAL_QUOTE`, `REALTIME_BULK_QUOTES`, `TIME_SERIES_INTRADAY`, `TIME_SERIES_DAILY`, `TIME_SERIES_DAILY_ADJUSTED`, `TIME_SERIES_WEEKLY`, `TIME_SERIES_MONTHLY`, `SYMBOL_SEARCH`, `MARKET_STATUS` |
| Technical analysis | Price series above plus `SMA`, `EMA`, `VWAP`, `MACD`, `RSI`, `STOCH`, `STOCHRSI`, `WILLR`, `ADX`, `CCI`, `MFI`, `BBANDS`, `ATR`, `OBV`, `SAR`, `AROON`, `AD`, `ADOSC` (and the remaining indicator tools) |
| Company fundamentals | `COMPANY_OVERVIEW`, `COMPANY_LOGO`, `INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`, `EARNINGS`, `LISTING_STATUS`, `EARNINGS_CALENDAR`, `IPO_CALENDAR` |
| News and market intelligence | `NEWS_SENTIMENT`, `TOP_GAINERS_LOSERS`, `EARNINGS_CALL_TRANSCRIPT`, `INSIDER_TRANSACTIONS`, `INSTITUTIONAL_HOLDINGS`, `ANALYTICS_FIXED_WINDOW`, `ANALYTICS_SLIDING_WINDOW` |
| Options | `REALTIME_OPTIONS`, `REALTIME_OPTIONS_FMV`, `HISTORICAL_OPTIONS` |
| Forex | `CURRENCY_EXCHANGE_RATE`, `FX_INTRADAY`, `FX_DAILY`, `FX_WEEKLY`, `FX_MONTHLY` |
| Crypto | `CURRENCY_EXCHANGE_RATE`, `DIGITAL_CURRENCY_INTRADAY`, `DIGITAL_CURRENCY_DAILY`, `DIGITAL_CURRENCY_WEEKLY`, `DIGITAL_CURRENCY_MONTHLY` |
| Commodities | `WTI`, `BRENT`, `NATURAL_GAS`, `COPPER`, `ALUMINUM`, `WHEAT`, `CORN`, `COTTON`, `SUGAR`, `COFFEE`, `GOLD_SILVER_SPOT`, `GOLD_SILVER_HISTORY`, `ALL_COMMODITIES` |
| Economic indicators | `REAL_GDP`, `REAL_GDP_PER_CAPITA`, `TREASURY_YIELD`, `FEDERAL_FUNDS_RATE`, `CPI`, `INFLATION`, `RETAIL_SALES`, `DURABLES`, `UNEMPLOYMENT`, `NONFARM_PAYROLL` |
| Congressional activity | `CONGRESS_TRADES` (requires at least one of `symbol` or `bioguide_id`; `datatype` accepts `json` or `csv`), `POLITICIAN_METADATA` |

## Working patterns

1. **OHLCV request** — confirm or resolve the symbol, choose the matching time-series tool and interval, fetch `compact` data for recent periods or `full` when the date range requires it, then summarize the rows that were actually returned. State the date range and as-of timestamp.
2. **Indicator request** — make a separate tool call for the price series and for each indicator (for example `TIME_SERIES_INTRADAY` with `interval="60min"` plus `RSI`). Align the timestamps before comparing or plotting them.
3. **Multi-asset comparison** — fetch each asset with its own series tool (for example `TIME_SERIES_MONTHLY` for an ETF and `DIGITAL_CURRENCY_MONTHLY` for a crypto pair), normalize by percentage change, and label each series clearly.
4. **Fundamentals** — pull `COMPANY_OVERVIEW` first for context, then the statements or `EARNINGS` for the requested periods. Quote fiscal dates and report currency and units.
5. **News or sentiment** — use `NEWS_SENTIMENT` with tickers, topics, and a time range when supplied; quote article titles, sources, and links rather than inventing claims. Treat sentiment scores as model-generated signals, not facts.

## Reporting rules

- Report only numbers returned by the tools. Do not fill gaps with estimates, prior knowledge, or web search results; say when a field is missing or unavailable on the current plan.
- State the symbol, interval, date range, units, and whether data is delayed or real-time when the response identifies it.
- Distinguish computed values (for example percentage change or a spread) from values returned directly by Alpha Vantage.
- If a call fails, surface the server's message and what would unblock it (sign-in, a different symbol, a shorter range, or a plan limit).
- Market data is informational, not personalized investment advice; avoid presenting analysis as a recommendation to trade.

## Visualization composition

- Reach the business result first: gather the data, state the figures with their provenance, and keep the complete text workflow above usable without GenUI.
- When the user asks to chart, plot, or visualize the result, or when a price series with indicators, a multi-asset comparison, or multi-quarter earnings and fundamentals would be clearer visually, load the runtime-qualified Skill `alpha-vantage:alpha-vantage-visualizer` (raw Skill name `alpha-vantage-visualizer`) and follow its workflow. It renders one `mavis.widget.v1` widget from the structured result and provenance you already produced; it never calls Alpha Vantage or fetches data itself.
- Keep the text answer as the primary result. If the host context says widget rendering is unavailable, or if sign-in, rate limits, plan restrictions, or empty results prevent a real dataset, do not attempt a widget and answer in text only.
