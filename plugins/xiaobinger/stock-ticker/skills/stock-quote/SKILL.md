---
name: stock-quote
description: Look up real-time stock quotes and price changes for A-share, Hong Kong and US tickers. Use when the user asks for a stock price, a quote, a change percentage, 行情, 股价, 涨跌, or names a ticker such as 600519, 000001, 00700 or AAPL.
---

# Stock Quote

Get live market data through the bundled `stock-quote` MCP server.

## Tools

- `get_quote(codes)` — quotes for one or more tickers. Accepts plain codes (`600519`, `000001`, `00700`, `AAPL`), prefixed codes (`sh600519`, `sz000001`, `hk00700`, `usAAPL`) and Chinese names (`贵州茅台`).
- `search_stock(query)` — resolves a code or Chinese name to its market identifier. Use it when a code is ambiguous, for example `000001` is both 平安银行 and 上证指数.

## Workflow

1. Call `search_stock` first when the user gives a Chinese name, a bare code that could belong to more than one instrument, or an unknown ticker. Otherwise call `get_quote` directly.
2. Call `get_quote` with every requested ticker in one call; the server batches the market request.
3. Report price, change amount, change percentage, and whichever extra indicators the user asked for. State the market of each ticker so 平安银行 and 上证指数 stay distinguishable.
4. Quote the timestamp of the data as the server reports it; quotes are live and change continuously.

## Notes

- Data comes from the public East Money quote endpoints. No account, key or login is involved.
- The quote endpoints serve A-share, Hong Kong, US and index instruments. Coverage of other instruments is not guaranteed.
- For a persistent view, the plugin also renders a ticker band above the chat input box; the tools here answer one-off questions.
