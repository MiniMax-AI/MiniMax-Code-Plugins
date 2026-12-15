---
name: alpha-vantage-visualizer
description: Render Alpha Vantage market-data results as mavis.widget.v1 dashboards and charts once the alpha-vantage Skill has fetched the data. Use when the user asks to chart, plot, or visualize price and volume, technical indicators, multi-asset performance, or earnings and fundamentals, or when a table of six or more comparable market-data points would be clearer visually.
---

# Alpha Vantage Visualizer

Turn the structured result already produced by the `alpha-vantage` business Skill into one interactive MiniMax Code widget. The business Skill stays responsible for tool calls, calculations, and the text answer; this Skill only presents that result.

## Non-negotiable boundaries

- Consume only the tool outputs and deterministic calculations from the business flow. Never fetch data, call an Alpha Vantage tool, refresh quotes, or repeat authenticated requests from the widget.
- Never invent rows, metrics, dates, units, or provenance. If a field is missing, show "Not available" or omit the mark; never zero-fill or interpolate.
- Never expose an API key, authorization header, token, or raw internal error text. Never switch to an `?apikey=` URL.
- Keep the widget self-contained: no remote images, fonts, or scripts beyond the host-controlled Chart.js CDN that the runtime injects for `chart` and `dashboard` kinds.

## Workflow

1. **Finish the business result first.** Resolve symbols, call the Alpha Vantage MCP tools, compute derived values, and record provenance: tool names, symbol, interval or fiscal period, date range, currency, units, as-of time, and data freshness (`realtime`, `delayed`, `end-of-day`, or `unknown`). If data could not be obtained (sign-in required, rate limit, premium restriction, empty result), stop and return the business Skill's text answer; do not render a widget with missing or fabricated data.
2. **Read the local foundation.** Before composing any widget, read `references/genui-widget/SKILL.md` and its linked files `references/color-system.md`, `references/visual-rules.md`, `references/widget-patterns.md`, and `references/widget-recipes.md`. Treat them as one binding contract for the DSL, theme tokens, security, data, fallback, and `sendPrompt` rules.
3. **Pick one recipe.** Match the result to `references/components.md` and normalize the payload to `references/data-schema.json`. Never mix two result kinds in one widget; call the business Skill again for a second dataset when needed.
4. **Emit one widget.** Produce exactly one complete `<mavis-widget>` in the final assistant message, after every tool call has finished. Do not write widget DSL to a file and do not call any tool after the widget.

## When to render and when to keep text

Render with `alpha-vantage-visualizer` when:

- the user asks to chart, plot, visualize, or dashboard market data; or
- the business result contains a comparable structured signal that text answers poorly: a price series with indicators, a multi-asset performance comparison, or multi-quarter earnings and fundamentals.

Keep the business Skill's text response (no widget) when:

- the user asks for a number, a headline quote, a news summary, or an explanation with no visual request;
- the result is a single latest quote or fewer than three comparable data points, where a chart adds noise;
- the answer is mostly narrative (news articles, transcripts, analyst commentary);
- the tools are unavailable, sign-in is incomplete, the response is a rate-limit or plan-limit message, or rows are empty;
- the current host context explicitly marks widget rendering unavailable.

Renderer choice by sample size:

- 6 or more comparable data points: use Chart.js inside `kind="chart"` or `kind="dashboard"`. Wrap every `<canvas>` in a container with an explicit CSS height; never use Chart.js with other kinds.
- 5 or fewer comparable data points: use CSS or inline SVG shapes and never call `new Chart(...)`.
- Single metric: a CSS KPI card is enough; a chart is not required.

## Widget contract summary

Follow the foundation for the full rules; these points are mandatory:

- Opening tag: `version="mavis.widget.v1"`, a valid `kind`, `title`, `streaming="html-first"`, `theme="app"`, `token-set="mavis.semantic.v1"`, `capabilities="resize"` (or `resize,sendPrompt` only when interactions are verified and used), and realistic height values.
- Sub-block order: `<mavis-style>`, `<mavis-html>`, `<mavis-data>`, `<mavis-script>`, `<mavis-fallback>`.
- `<mavis-meta type="json">` always includes `summary`, `dataSource`, and `chartType`; it adds `interactions` entries with `"capability": "sendPrompt"` for each visible follow-up action.
- All data lives in `<mavis-data name="...">` JSON blocks and is read from `window.__mavisData` in `<mavis-script>`. Never read data from DOM-embedded JSON and never hardcode the dataset inside the script.
- Theme-sensitive CSS uses only host tokens: `--mw-bg`, `--mw-surface`, `--mw-surface-muted`, `--mw-text`, `--mw-text-muted`, `--mw-text-subtle`, `--mw-border`, `--mw-accent`, `--mw-success`, `--mw-danger`, `--mw-warning`, `--mw-chart-1` through `--mw-chart-6`, `--mw-chart-grid`, `--mw-chart-axis`. Never add fallback values to `var(--mw-*)`, and never use fixed hex backgrounds, text, borders, or hover, focus, selected, or disabled palettes.
- Canvas and Chart.js colors come from `window.mavisTheme.tokens` and are updated on the `mavis:theme-change` event, followed by `chart.update('none')`.
- No `<script>` inside `<mavis-html>`, no inline event handlers, no `eval`, `new Function`, dynamic `import()`, `fetch`, `XMLHttpRequest`, `document.cookie`, `localStorage`, or `sessionStorage`. Do not use or advertise `submitForm`.
- Round displayed numbers; use `Intl.NumberFormat` for volumes and large amounts. Show the key values and the provenance line (symbol, interval or period, date range, tools, as-of time, freshness) in the layout, not only in tooltips.
- Add `<mavis-fallback>` with a 2-4 sentence summary and the top 3-5 values so a failed render still communicates the result.

## Interactions

- Keep filtering, date-window presets, series toggles, tooltips, and quarter selection local in the widget script; they must visibly change a series, table, inspector, or readout.
- Use `window.mavis.sendPrompt(text, metadata)` only for a meaningful reasoning follow-up, only from a visible clickable element, only when `capabilities` includes `sendPrompt` and the host supports it. No hidden auto-sends, no `submitForm`.
- For every `sendPrompt`, pass condensed `selectedData` with stable identifiers (symbol, date or fiscal period, and the few values needed for reasoning). Do not pass whole raw series or secrets. `text` and `userIntent` must be in the conversation language, and `metadata.userIntent` is user-intent context, not an English-only label.
- If `sendPrompt` support is not verified in the active host, omit it from `capabilities` and emit no handlers; the widget must still be useful with local interactions and `resize`.

## States and fallback behavior

- **Working:** populated layout with visible key values, chart, and provenance.
- **Loading:** keep the frame; show `--` in KPI slots and a `--mw-surface-muted` chart wrapper until the script draws.
- **Empty:** keep the layout intact and show one centered line explaining that no rows were returned for the requested range or symbol.
- **Error:** keep the surrounding layout and show a short inline message; never dump stack traces, HTTP dumps, or raw auth errors.
- **Auth or plan limit:** do not render a widget. Return the business Skill's text answer explaining the sign-in path (`minimax://plugin/details?name=alpha-vantage`) or the plan restriction reported by the server.
- **Text fallback:** `<mavis-fallback>` must carry a concise summary, top 3-5 values, and provenance so the result survives a render failure.

## Reference files

- `references/components.md` — three domain component recipes and their selection rules.
- `references/data-schema.json` — normalized payload schema for the three result kinds.
- `references/examples.md` — complete valid example widget grounded in the schema.
- `references/genui-widget/SKILL.md` — forked GenUI foundation (protocol, theme, security, recipes).
- `genui.json` — protocol, forked provenance, and source digest.
