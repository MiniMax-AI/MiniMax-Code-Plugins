---
name: show-me-your-work-visualizer
description: "Render a show-me-your-work decisions.tsv decision trail as a mavis.widget.v1 audit dashboard: decision and phase counts, missing-evidence rows, phase distribution, filterable trail table, row inspector, and follow-up prompts. Use after pstack-mcode:show-me-your-work has written or updated a decision trail, when the user asks to visualize or dashboard the trail, or when the trail has at least three rows and a visual review is selected."
---

# Show me your work visualizer

Turns the text trail produced by `pstack-mcode:show-me-your-work` into one audit dashboard so a reviewer can see where evidence is missing and decide which decision to challenge first. The text trail, its audit, and the Attention section in the business skill remain the complete result and never depend on this skill.

## Fork provenance

This is a forked Visualizer for the local plugin `pstack-mcode`. Protocol `mavis.widget.v1`, fork metadata in [`genui.json`](genui.json). The bundled foundation lives at `references/genui-widget/` and is authoring material only. Forking cannot relax Host iframe sandbox, CSP, capability, output-size, or protocol checks.

## When to render, and when to keep text

Render the dashboard only when all hold:

- `pstack-mcode:show-me-your-work` has produced or updated a `decisions.tsv` (or `.audit/<task-slug>.tsv`) trail for this run.
- The trail has at least 3 data rows (not counting the header).
- The user asks for a visual review (`看板`, `可视化`, `dashboard`, `整理成图`), or the host or workflow explicitly selects visualization.
- Every row's cells can be shown without exposing a secret, credential, token, or private unrelated path. If any cell holds a secret, do not render it; keep the text trail and tell the user which row needs redaction before a dashboard can be shown.

Keep the business skill's text reply and do not emit a dashboard when the trail is absent, has fewer than 3 rows, is mostly free-form narrative outside the six TSV columns, or visualization was not selected.

## Input contract

1. Reach the business result first. Load `pstack-mcode:show-me-your-work` (or read the trail that run already wrote); do not re-log, re-audit, or replace its workflow. Never invent rows, metrics, or conclusions.
2. Parse the TSV exactly as written: header `ts`, `phase`, `decision`, `why`, `evidence`, `result`, then one row per decision. Preserve every cell verbatim. Do not reformat timestamps, translate cells, or drop empty strings.
3. Add only stable identifiers and the derived flag defined in [`references/data-schema.json`](references/data-schema.json):
   - `rowId`: `r1` … `rn` in file order.
   - `hasEvidence`: `evidence.trim()` is not empty and not `-` or `—`.
   - Counts (`rowCount`, phase count, missing-evidence count, phase counts) computed from `rows` only.
4. This flow needs no login, file fetch from the Widget, MCP call, or network request. The Widget only transforms the dataset already produced by the business flow.

## Read the foundation before authoring

Read these files in full, then the domain references:

- [`references/genui-widget/SKILL.md`](references/genui-widget/SKILL.md)
- [`references/genui-widget/references/color-system.md`](references/genui-widget/references/color-system.md)
- [`references/genui-widget/references/visual-rules.md`](references/genui-widget/references/visual-rules.md)
- [`references/genui-widget/references/widget-patterns.md`](references/genui-widget/references/widget-patterns.md)
- [`references/genui-widget/references/widget-recipes.md`](references/genui-widget/references/widget-recipes.md)
- [`references/components.md`](references/components.md), [`references/data-schema.json`](references/data-schema.json), [`references/examples.md`](references/examples.md)

## Choose the recipe

- Default: `trail-overview-dashboard` in `references/components.md`, a `kind="dashboard"` audit view with KPI cards, phase distribution, filterable table, and row inspector.
- When the user asks only about gaps: `evidence-gap-triage`, which preselects the missing-evidence filter and keeps the same dataset and handlers.
- Never emit more than one `<mavis-widget>` in the final message.

## Renderer cardinality rule

- 5 or fewer distinct phases: draw the phase distribution with CSS or inline SVG bars. Do not call `new Chart(...)`.
- 6 or more distinct phases: use Chart.js for the phase distribution in `kind="dashboard"`, inside a wrapper with an explicit CSS height, initialized from `window.__mavisData`, colored from `window.mavisTheme.tokens`, and refreshed on `mavis:theme-change`.

## Output contract

Emit exactly one complete `<mavis-widget>` in the final assistant message, after every file, retrieval, validation, and todo tool has finished. No tool call follows the Widget.

Opening tag: `version="mavis.widget.v1"`, `kind="dashboard"`, `capabilities="resize,sendPrompt"`, `streaming="html-first"`, `theme="app"`, `token-set="mavis.semantic.v1"`, plus `title`, `height`, `min-height`, `max-height`.

Block order: `<mavis-meta type="json">`, `<mavis-style>`, `<mavis-html>`, `<mavis-data name="trail" type="json">`, `<mavis-script>`, `<mavis-fallback>`.

- `mavis-meta` includes `summary`, `dataSource`, `chartType: "dashboard"`, `conversationLanguage`, and `interactions` entries whose `capability` is exactly `"sendPrompt"` for every follow-up button.
- Theme-sensitive CSS uses only host tokens from the Theme safety gate: `--mw-bg`, `--mw-surface`, `--mw-surface-muted`, `--mw-text`, `--mw-text-muted`, `--mw-text-subtle`, `--mw-border`, `--mw-accent`, `--mw-success`, `--mw-danger`, `--mw-warning`, `--mw-chart-1`…`--mw-chart-6`, `--mw-chart-grid`, `--mw-chart-axis`. Never add fallback values to `var(--mw-*)`, never use a fixed light or dark palette, no gradients, no shadows, minimum 12px text, sentence case.
- `<mavis-script>` reads data only from `window.__mavisData['trail']`. No `<script>` inside `<mavis-html>`, no `eval`, `new Function`, dynamic `import`, `fetch`, `localStorage`, `sessionStorage`, `document.cookie`, or remote assets. No `submitForm`.
- Filtering, phase selection, row selection, and row rendering are local. `window.mavis.sendPrompt(text, metadata)` is used only for reasoning follow-ups: challenge the selected row, audit all missing-evidence rows, or review the selected phase. Each click calls `sendPrompt` once with minimal selected data (`logPath`, `rowId`/`rowIds`, and that row's original fields) and current `visibleFilters`. `text` and `userIntent` use the conversation language (Chinese for `zh`).
- The footer or header shows provenance: source log path and row count taken from the dataset.
- `<mavis-fallback>` carries the key counts, the top missing-evidence rows, and what the text reply already says; prose outside the Widget is at most two short sentences.

## States

- **Working:** the dashboard above, populated from `window.__mavisData['trail']`.
- **Loading:** first paint shows the layout frame with `--` in KPI values and an empty table body until the script fills them.
- **Empty:** when `rows.length === 0`, keep the frame, show one centered line `这份决策记录还没有数据行`, keep KPIs at `0`, disable follow-up buttons, and show no fabricated rows.
- **Error:** malformed TSV, missing required columns, or a failed parse keeps the layout and shows one inline line such as `决策记录格式无法解析：需要 ts、phase、decision、why、evidence、result 六列`. Never show a stack trace or raw internal error text.
- **Permission or unreadable log:** no Widget. Return the business skill's text reply and one line naming the log path that could not be read.
- **Non-visual fallback:** fewer than 3 rows, missing log, or sensitive cells: keep the text trail and Attention section only.

## Pre-output self-check

- Exactly one complete `<mavis-widget>`, final message only.
- Dataset matches `references/data-schema.json`; counts equal recomputation from rows; sample-vs-renderer rule respected.
- Every `--mw-*` reference is in the allowed token list and no `var(--mw-*)` has a fallback value.
- Every visible sendPrompt action has a matching `interactions` entry and exactly one handler.
- Fallback repeats the same counts and missing-evidence rows without inventing data.
