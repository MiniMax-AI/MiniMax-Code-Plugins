# Component recipes - Twinmotion scene cost audit

Two domain recipes. Both consume the normalized payload defined in `data-schema.json`. Neither
reads a tool, and neither invents a row.

## Recipe 1 - `scene-cost-audit`

**Business question.** Is this Twinmotion scene heavy enough to optimize before rendering, and
what did the last optimization pass actually save?

**Selection rule.** Use this recipe when the payload carries a `totals` block. Add the
before/after table only when `previous` is present and not null. When `previous` is null, render
the current state without a comparison and say that no earlier measurement exists.

**Required input fields.**

| Field | Unit | Null policy | Provenance |
| --- | --- | --- | --- |
| `scene` | - | render as "Unknown scene" | Twinmotion project or scene name |
| `measuredAt` | ISO 8601 | omit the timestamp row | measurement result |
| `costScore` | points 0-100 | render as "not reported", never 0 | Twinmotion scene cost measurement |
| `vramEstimateMb` | MB | render as "not reported", never 0 | Twinmotion scene cost measurement |
| `totals.objects` | count | "not reported" | scene cost measurement |
| `totals.triangles` | count | "not reported" | scene cost measurement |
| `totals.materials` | count | "not reported" | scene cost measurement |
| `totals.lights` | count | "not reported" | scene cost measurement |
| `categories[]` | counts | omit a category whose count is missing | asset inventory grouped by category |
| `previous` | same shape | null means no comparison | earlier measurement from the same session |
| `provenance` | - | always present | shown in the footer |

**Widget kind and layout.** `kind="dashboard"`.

1. KPI row, four cards: scene cost score, estimated VRAM, objects, triangles. Each card carries
   the delta against `previous` when a comparison exists. Lower is better for every metric on this
   card, so a negative delta is the good direction; say so in the row caption.
2. Category breakdown: one horizontal bar per category, width proportional to its triangle count
   and labelled with the count. Single series, so the bars use `var(--mw-accent)`.
3. Comparison table: metric, before, after, delta. Omit the whole block when `previous` is null.
4. Provenance footer: app, source and MCP server.

**Semantic hierarchy.** The cost score and the VRAM estimate decide the render decision, so they
are the first two KPI cards. Counts and the category breakdown explain the score.

**Local interactions.** Sorting the category bars by triangle count, toggling the comparison table
between absolute and percentage deltas, and a tooltip on each category row showing count and
triangle share. All of these are local to the Widget - no model round trip.

**Reasoning follow-ups.** Two are meaningful and both are optional:

- "optimize the heaviest category" - carries the category id, its label, its count and its triangle
  share, so the follow-up acts on one exact row.
- "explain the cost score" - carries the scene name, the score and the VRAM estimate.

**Loading, empty, error, auth and fallback.**

- Loading - the measurement is still running: answer in text, no Widget.
- Empty - no measurable content: answer in text, no Widget.
- Error - render the metrics that were reported, mark the rest "not reported", and keep the text
  explanation next to the Widget.
- Auth - the MCP server refused the request: report the refusal in text only.
- Text fallback - a short summary with the cost score, the VRAM estimate, the object and triangle
  counts, and the three heaviest categories.

## Recipe 2 - `scene-category-breakdown`

**Business question.** Where is the geometry budget going?

**Selection rule.** Use this recipe when the user asks only about the category distribution and the
payload carries `categories`. If the user also asks about cost or VRAM, use recipe 1 instead.

**Required input fields.** `categories[]` with `id`, `label`, `count` and `triangles`; `scene`;
`provenance`.

**Widget kind and layout.** `kind="chart"` with CSS and SVG bars when there are 5 or fewer
categories, and a Chart.js horizontal bar chart when there are 6 or more. The renderer must match
the row count.

**Semantic hierarchy.** Categories ordered by triangle count, largest first.

**Local interactions.** Sorting by triangle count or by object count, and a tooltip showing the
share of the total triangle budget.

**Reasoning follow-up.** One: "which of these categories should I optimize first" - carries the
ordered category ids with their triangle shares.

**Loading, empty, error, auth and fallback.** As recipe 1, with the fallback reduced to the
category names, counts and triangle shares.
