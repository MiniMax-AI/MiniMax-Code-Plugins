# Component recipes

Every recipe renders exactly one `<mavis-widget>` and obeys `references/genui-widget/SKILL.md`.

## Shared rules

- Data comes only from the dataset in `data-schema.json`, read in `<mavis-script>` as `window.__mavisData['queue']`.
- Theme-sensitive styling uses only the `--mw-*` tokens from the foundation's Theme safety gate.
- Filtering, sorting, and view toggles stay local. `sendPrompt` is reserved for reasoning follow-ups.
- Both `text` and `userIntent` are written in the conversation language.
- `selectedData` carries job id, phase, status, attempts, and the error string only. Never tokens, credentials, or full remote paths.

## Recipe 1 — queue-overview (default)

**Business question.** At a glance: how far is the queue, what is blocking it, and which jobs need a decision.

**Selection rule.** Use when the state has been read and the user asked for an overview, or when the queue has more than 5 jobs or any anomaly.

**Required input fields.**

| Field | Unit | Null policy | Provenance |
| --- | --- | --- | --- |
| meta.project | text | fall back to manifest.json project | queue_state.json meta |
| meta.started | ISO8601 UTC | hide the line when null | queue_state.json meta |
| capacity.max_parallel | slots | hide the denominator when null | manifest.json |
| phases[].name | text | required | queue_state.json |
| phases[].status | enum | required | queue_state.json |
| phases[].depends_on | list | treat missing as empty | queue_state.json |
| jobs[].id | text | required, stable identifier | queue_state.json |
| jobs[].phase | text | required | queue_state.json |
| jobs[].status | enum | required | queue_state.json |
| jobs[].attempts | count | show an em dash when null | queue_state.json |
| jobs[].error | text | show an em dash when null | queue_state.json |

**Widget kind and layout.** `kind="dashboard"` with `capabilities="resize,sendPrompt"`. Order: title line, KPI row (total, completed, running with the slot denominator, anomalies), phase progress card, status distribution card, anomaly table, action bar.

**Semantic hierarchy.** The anomaly count and the phase that is not terminal are the primary signals; the status distribution is supporting context.

**Local interactions.** A toggle switches the table between anomalies only and all jobs. Hover highlights a row. Nothing is sent.

**Reasoning follow-ups.**

- Click a job row to diagnose that job. Payload: job id, phase, status, attempts, error.
- Action button to order the anomaly list. Payload: anomaly ids with phase and status.
- Action button to explain phase dependencies and the current blocker. Payload: the phase list.

**States.**

- Working: the populated dashboard.
- Loading: KPI values show `--`, tracks stay empty, the table shows one placeholder row.
- Empty: keep the layout and state that the state file has no jobs yet.
- Error: keep the layout and show one short inline line, never a stack trace or a remote path.
- Permission or auth: the Visualizer performs no authenticated call. If the state was never read, stop and keep the text answer.
- Text fallback: status counts, phase progress, and the anomaly list.

## Recipe 2 — phase-progress

**Business question.** How far is each phase, and which phase is waiting on a dependency?

**Selection rule.** Use when the user only asks about phase progress and the state has 2 to 5 phases.

**Required input fields.** `phases[].name`, `phases[].status`, `phases[].depends_on`, and the per-phase job counts derived from `jobs[]`.

**Widget kind and layout.** `kind="chart"` with CSS bars only: one row per phase carrying a status chip, a terminal-share bar, and a `terminal / total` counter.

**Local interactions.** Hover highlights a phase row.

**Reasoning follow-ups.** One button explains the dependency chain. Payload: the phase list with `depends_on`.

**States.** Same as Recipe 1. When a phase has no jobs, show `0 / 0` and a muted note instead of a bar.

## Recipe 3 — anomaly-triage

**Business question.** Which jobs are stuck or retrying, and what should be handled first?

**Selection rule.** Use when the user asks which jobs failed, are stuck, or are retrying.

**Required input fields.** `jobs[].id`, `jobs[].phase`, `jobs[].status`, `jobs[].attempts`, `jobs[].error`, `jobs[].expected_output`.

**Widget kind and layout.** `kind="dashboard"` with a single table card and an action bar; the KPI row is reduced to the anomaly count.

**Local interactions.** Sorting by attempts or by phase stays inside the widget.

**Reasoning follow-ups.** A row click diagnoses one job; the action button orders all anomalies.

**States.** Empty means no job is in `failed_oom`, `failed_other`, or `stuck`; say so in one line and keep the table shell.

## Renderer rule

CSS and inline SVG while a chart shows 5 or fewer comparable points. When a chart would show 6 or more comparable points — a per-job duration chart, for example — use Chart.js, and only inside `kind="chart"` or `kind="dashboard"`.
