---
name: twinmotion-scene-build-visualizer
description: Render the Twinmotion 2027.1 scene-cost and optimization audit as a mavis.widget.v1 dashboard - KPI cards for object, triangle, material and light counts, the scene-cost score with its VRAM estimate, and before/after deltas from an optimization pass. Use after the unreal-twinmotion:twinmotion-scene-build workflow has measured the scene cost and the audit is clearer as a visual comparison than as prose.
---

# Twinmotion scene cost and optimization visualizer

## What this skill does

It renders one business result - the scene-cost and optimization audit produced by the
`unreal-twinmotion:twinmotion-scene-build` workflow - as a `mavis.widget.v1` dashboard.

It never fetches data, never calls a Twinmotion or Unreal tool, and never invents a metric. It
transforms the structured result that the business flow already produced.

## Read before authoring

1. Read `references/genui-widget/SKILL.md` in full, then the files it links to under
   `references/genui-widget/references/` (`color-system.md`, `visual-rules.md`,
   `widget-patterns.md`, `widget-recipes.md`).
2. Read `references/components.md` for the component recipes and `references/data-schema.json` for
   the normalized payload contract.
3. `references/examples.md` holds one complete, valid Widget built on that contract. Match its
   structure, theme-token usage and fallback shape.

## When to render

Render when the business flow already produced the normalized audit payload and at least one of
these is true:

- the user asked to compare the scene before and after an optimization pass;
- the scene cost score or the VRAM estimate decides whether a render is worth starting;
- the user asked for a breakdown of the scene by category.

Keep the text response when:

- only one or two numbers exist and no comparison is needed;
- the measurement failed, returned nothing, or the app refused the request;
- the values are estimates the MCP server never reported. Never render a number the tool did not
  return.

When the text response is enough, do not emit a Widget at all.

## How to render

1. Take the payload the business flow already produced and map the Twinmotion tool fields onto the
   normalized shape in `references/data-schema.json`. Do not call a tool from this skill.
2. Choose the recipe in `references/components.md`:
   - `scene-cost-audit` - dashboard, the full audit with the before/after comparison;
   - `scene-category-breakdown` - chart, a category-only question.
3. Emit exactly one final `<mavis-widget>` in the last message, after every tool call has finished.
   Never call a tool after the Widget.
4. Keep `<mavis-meta>`, `<mavis-style>`, `<mavis-html>`, `<mavis-data>`, `<mavis-script>` and
   `<mavis-fallback>` in the order the foundation requires, and use only the `--mw-*` theme tokens.
5. Use the renderer the data size requires: CSS and SVG for 5 or fewer comparable rows, Chart.js
   only for a standard analytical chart with 6 or more data points.

## States

- Working - the payload is complete: render the dashboard.
- Loading - the measurement is still running: return the text answer instead of a Widget.
- Empty - the scene has no measurable content: say so in text, no Widget.
- Error or missing values - show the metrics that were reported and mark the rest as
  "not reported". Never substitute zero for a missing value.
- Permission or authentication - the Twinmotion MCP server refused the request: report that in
  text. Never expose credentials, tokens or raw internal errors in the Widget.

## Follow-up prompts

`window.mavis.sendPrompt()` is available in MiniMax Code Desktop. Use it only for a meaningful
reasoning follow-up on one row, for example asking which optimization to apply to the heaviest
category. Send the minimum payload: the metric id, its label and its value.

Both the `text` and the `userIntent` must be written in the language the user is speaking. Do not
use `submitForm`, do not forge a click, and never let a prompt carry a data source the Widget did
not already show.
