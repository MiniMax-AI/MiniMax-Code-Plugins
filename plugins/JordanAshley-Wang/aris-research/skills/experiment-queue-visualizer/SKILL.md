---
name: experiment-queue-visualizer
description: Render an already-read experiment-queue state as one mavis.widget.v1 dashboard with phase progress, job status distribution, and clickable anomaly triage. Use only after experiment-queue has produced or read queue_state.json plus manifest capacity and the user asks to see queue progress, 队列进度, 队列看板, 哪些任务卡住了, or wants an at-a-glance view instead of raw JSON. Never use it to fetch queue state, launch jobs, or replace the text summary.
---

> **MCode 适配版（aris-research）** — 本 skill 是用户自有的派生可视化 Skill，只渲染 `experiment-queue` 已经产生的结果，不改变业务语义。
> 运行时全名：`aris-research:experiment-queue-visualizer`；业务入口仍是 `aris-research:experiment-queue`。

# Experiment Queue Visualizer

Turn a queue state that `experiment-queue` has already read into exactly one dashboard widget.

## Input contract

Consume only structured data the business flow already produced:

- `queue_state.json` as read by `experiment-queue` Step 4 (Monitoring) or Step 5 (Post-completion).
- Capacity fields from `manifest.json`: `max_parallel` and `gpus`.

Never SSH, never re-run `queue_manager.py`, never call an authenticated or remote endpoint, and never invent jobs, statuses, timestamps, or counts that are not in the state file. A missing field renders as its null state (see `references/components.md`); it is never filled with an estimate.

Map the state into the dataset shape in `references/data-schema.json` and keep job `id` values stable — they are the identifiers user actions refer to.

## Before authoring a widget

Read `references/genui-widget/SKILL.md` and its linked references (`color-system.md`, `visual-rules.md`, `widget-patterns.md`, `widget-recipes.md`) inside this Skill directory. They are the binding contract for the envelope, theme tokens, security limits, data handling, and `sendPrompt`.

## When to render

Render when all of these hold:

- the queue state has already been read in this conversation;
- the user asked to see progress, status distribution, phases, or stuck and failed jobs, or the state has enough jobs that a text answer would be a wall of JSON;
- the data contains nothing beyond job ids, phase names, statuses, counts, timestamps, and error strings already visible in the text answer.

Keep the plain text answer when:

- the state has not been read yet;
- the user asked for one specific number or one specific job;
- the queue has 5 or fewer jobs and no anomaly — two lines of text are clearer;
- the widget would need data the state file does not contain.

## Component selection

Choose one recipe from `references/components.md`:

- `queue-overview` (dashboard) — default: KPI row, phase progress, status distribution, anomaly table.
- `phase-progress` (compact chart) — when the user only asks how far each phase is.
- `anomaly-triage` (compact table) — when the user only asks which jobs are stuck or retrying.

Emit exactly one final `<mavis-widget>` by default. Never emit a draft widget, two alternatives, or a widget in an intermediate message that still requests a tool.

## Rendering rules

- CSS and inline SVG while a chart shows 5 or fewer comparable points. When a chart would show 6 or more comparable points, use Chart.js, and only inside `kind="chart"` or `kind="dashboard"`.
- Use only the `--mw-*` tokens listed in the foundation's Theme safety gate. No fallback values inside `var()`, no fixed light or dark palette.
- Round every displayed number and format counts with `Intl.NumberFormat`.
- Keep key values visible in the layout, not only in tooltips.
- Read data in `<mavis-script>` from `window.__mavisData['queue']` only; never reconstruct rows from the DOM.
- Bind interactions with `addEventListener`. No inline handlers, no `submitForm`, no auto-send, no forged clicks.

## States

- **Working** — the populated dashboard.
- **Loading** — layout frame with muted placeholders: KPI values show `--`, bars show an empty track, the table shows one placeholder row.
- **Empty** — layout intact, one centered line stating that the state file has no jobs yet.
- **Error** — keep the surrounding layout and show one short inline message, for example that the state file could not be parsed. Never surface raw stack traces, remote paths, or credentials.
- **Permission or auth** — the Visualizer performs no authenticated call. If the state could not be read because SSH or the remote host is unavailable, stop and keep the business Skill's text answer instead of rendering guessed data.
- **Non-visual fallback** — always include `<mavis-fallback>` with the status counts, the phase progress, and the anomaly list.

## Follow-ups

Use `window.mavis.sendPrompt(text, metadata)` only for reasoning follow-ups: diagnosing one stuck job, ordering the anomaly list, explaining phase dependencies. Filtering and view toggles stay local.

Both `text` and `userIntent` must be written in the conversation language. `selectedData` carries only job id, phase, status, attempts, and the error string — never tokens, host credentials, or full remote paths.

## After emitting

The complete widget must be the final assistant message, after every retrieval and validation tool has finished. Do not call any tool after emitting it.

## Files

- `genui.json` — protocol and forked provenance.
- `references/data-schema.json` — dataset schema, derived metrics, provenance.
- `references/components.md` — component recipes, states, interactions.
- `references/examples.md` — one complete representative widget.
- `references/genui-widget/` — the forked foundation; read it before authoring.
