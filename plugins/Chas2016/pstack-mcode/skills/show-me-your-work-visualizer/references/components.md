# Components

Domain-specific component recipes for the `decisions.tsv` audit dashboard. Both consume the same dataset defined in `data-schema.json`; neither fetches data or invents rows.

## Recipe 1: `trail-overview-dashboard` (default)

**Selection rule.** Use when a parsed trail has 3 or more data rows and the user asked for a visual review of the trail, or the workflow selected visualization. Use the full trail even if only some rows are interesting.

**Business question.** Which decisions in this run have weak or missing evidence, how is work spread across phases, and which decision should a reviewer challenge first?

**Required input fields, units, null policy, provenance.**

- Source: `logPath` and every row's six original TSV cells (`ts`, `phase`, `decision`, `why`, `evidence`, `result`) shown verbatim.
- Units: counts are integers shown as `条` (rows), `个` (phases). No percentages for counts unless shown as plain counts.
- Null policy: an empty original cell is displayed as `（原表为空）` in the inspector; in the table the `result` cell shows `缺证据` when `result` is empty and evidence is missing. Never backfill a missing cell.
- Derived fields: `rowId` (file order `r1`…`rn`) and `hasEvidence` (`evidence.trim()` is not empty and not `-` or `—`). `rowCount`, distinct `phase` count, missing-evidence count, and per-phase counts are recomputed from `rows` only.
- Provenance: the header shows `来源：<logPath> · <rowCount> 条决策 · <phaseCount> 个阶段`.

**Widget kind and layout.**

- `kind="dashboard"`, `capabilities="resize,sendPrompt"`, `theme="app"`, `token-set="mavis.semantic.v1"`.
- Vertical semantic hierarchy: provenance header → three KPI cards (`决策条数`, `阶段数`, `缺证据条数`) → phase distribution card → decision table card with filter bar → inspector card with follow-up actions.
- Phase distribution: one row per distinct phase in first-appearance order, each with phase label, track/fill bar sized to `count / max(counts)`, and count label. Use CSS/SVG bars for 5 or fewer distinct phases and no `new Chart(...)`. Use Chart.js (horizontal bars, explicit-height wrapper) only for 6 or more distinct phases, colored from `window.mavisTheme.tokens` and updated on `mavis:theme-change`.
- Table: columns `时间`, `阶段`, `决策`, `结果`; rows selectable with mouse and keyboard; rows missing evidence carry the warning token on the status cell.
- Inspector: shows selected row's `decision`, `why`, `evidence`, `result`; a status note says `缺少证据，建议先追问` or `证据指针已记录`.

**Local interactions.**

- Filter chips: `全部` and `只看缺证据` toggle a local flag; the `<select>` beside them filters one phase; both update the table and the empty-state line without any model call.
- Row click or Enter/Space selects the row, updates the inspector, and marks the row selected.
- Local state only: `missingOnly`, selected phase, selected `rowId`.

**Optional reasoning follow-ups (sendPrompt).**

| action | Button | When enabled | `text` (conversation language) | `selectedData` | `userIntent` |
| --- | --- | --- | --- | --- | --- |
| `follow-up-row` | `追问这条决策` | a row is selected | `这条决策缺少证据，请追问并补齐证据后再继续：<decision>` or `请核查这条决策的证据链：<decision>` | `{ logPath, rowId, ts, phase, decision, why, evidence, result, hasEvidence }` | `追问所选决策的证据链` |
| `follow-up-missing` | `核查全部缺证据行` | missing-evidence count > 0 | `请逐条核查 <logPath> 中缺少证据的 <n> 条决策，并说明每条该补什么证据。` | `{ logPath, rowIds, count }` | `核查全部缺证据决策并列出补齐建议` |
| `follow-up-phase` | `复核所选阶段` | rows exist; uses the filtered phase, else the selected row's phase | `请复核阶段「<phase>」的决策链，指出证据最薄弱的一步。` | `{ logPath, phase, rowIds, count }` | `复核所选阶段的决策链并指出薄弱证据` |

Every button calls `window.mavis.sendPrompt` once through `addEventListener`, passes `visibleFilters: { missingOnly, phase }`, and sets `metadata.action` to the matching `mavis-meta.interactions[].id`. `text` and `userIntent` must match the conversation language.

**States.**

- Loading: KPI values read `--`, table body empty, structure already painted.
- Empty: zero rows keeps the frame; KPI values `0 条` / `0 个` / `0 条`; one centered line `这份决策记录还没有数据行`; phase card shows no bar rows; follow-up buttons disabled.
- Error: parse failure or missing columns keeps the frame and shows one inline line `决策记录格式无法解析：需要 ts、phase、decision、why、evidence、result 六列`; never a stack trace.
- Permission or unreadable log: no dashboard; keep the business skill text reply plus one line naming the unreadable path.
- Text fallback: `<mavis-fallback>` restates the three counts, phase counts, and missing-evidence rows as Markdown; the business skill's text trail and Attention section remain the primary text result.

## Recipe 2: `evidence-gap-triage`

**Selection rule.** Use when the user asks only to find or fix evidence gaps, and missing-evidence rows exist (`missingCount >= 1`). Do not use when the trail has no missing-evidence rows; fall back to `trail-overview-dashboard`.

**Business question.** Which rows lack evidence, what does each claim, and what pointer would make each one checkable?

**Input.** Same dataset. Only rows with `hasEvidence === false` are shown; the header states `只看缺证据：<missingCount> / <rowCount> 条`.

**Kind and layout.** `kind="dashboard"` with the KPI row reduced to `缺证据条数`, `总决策条数`, and `涉及阶段数`; then the filtered table and the same inspector; phase distribution is omitted unless missing rows span 6 or more distinct phases (then Chart.js with explicit-height wrapper).

**Local interactions.** Row selection and a `显示全部` toggle that reveals the full trail in place. `只看缺证据` is preselected.

**Reasoning follow-ups.** The same three sendPrompt actions as Recipe 1 with `visibleFilters.missingOnly: true`; `follow-up-phase` uses the selected row's phase.

**States.** Same loading, empty, error, permission, and text-fallback rules. When `missingCount === 0`, show the empty line `没有缺少证据的决策行` and disable `follow-up-missing`.
