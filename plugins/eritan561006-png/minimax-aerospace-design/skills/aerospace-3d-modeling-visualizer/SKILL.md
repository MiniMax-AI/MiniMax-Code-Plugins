---
name: aerospace-3d-modeling-visualizer
description: Render the verification result of an aerospace 3D model build as a mavis.widget.v1 panel - the model-verification check set with measured versus expected values, deviations and evidence sources, plus the export hand-off manifest. Use after aerospace-3d-modeling has produced a verification result and a panel makes the release decision clearer than the text result alone.
---

# Aerospace 3D Modeling Visualizer

This Skill is the optional visual surface of `aerospace-3d-modeling`. It renders a result the
business flow has already produced. It never fetches data, never repeats an authenticated CAD
call, and never invents a row, a metric, a provenance or a conclusion.

The business Skill stays complete on its own. When the text result is enough, there is no widget.

## Read before authoring

Read the local foundation completely, then follow it:

- `references/genui-widget/SKILL.md` - DSL protocol, theme safety gate, security rules, renderer
  selection, sendPrompt contract, final answer contract.
- `references/genui-widget/references/color-system.md` - the only permitted theme tokens.
- `references/genui-widget/references/visual-rules.md` - layout, typography, required states.
- `references/genui-widget/references/widget-patterns.md` - renderer selection and CSS/SVG patterns.
- `references/genui-widget/references/widget-recipes.md` - scaffolds and interaction patterns.
- `references/components.md` - the domain recipes and their selection rules.
- `references/data-schema.json` - the input contract.
- `references/examples.md` - one complete worked example.

This Skill is a fork of the Creator foundation (`genui.json` records the provenance and the
source digest). It is user-owned: the components, rules and business behavior here may be changed.
Forking does not relax Host enforcement - iframe sandboxing, CSP, allowed capabilities, output
size limits and protocol validation still apply.

## When to render

Render a panel only when all of these hold:

1. `aerospace-3d-modeling` has already produced a verification result with at least four
   checks, and at least one check is not `pass`.
2. The decision on the table is "can this model be released or exported", and the checks carry
   measured values, expected values and evidence that a table reads faster than prose.
3. The data is already in hand. If the CAD engine is unreachable, the checks have not run, and a
   panel would imply that they had - keep the text result instead.

Otherwise stay with the business Skill's own text response. The text result must be written first
and must stand alone.

## Choosing the recipe

- Verification checks present, at least one not passing -> Recipe A, the model verification panel.
- At least three exported files to hand off -> Recipe B, the export and hand-off manifest.
- Both may appear, but only one Widget is emitted. In that case Recipe A is the panel and the
  manifest becomes a compact section inside it.

Full rules, field contracts, null policy and state handling are in `references/components.md`.

## Authoring rules

- Emit exactly one `<mavis-widget>`, by default, in the final assistant message after every
  retrieval, file operation and validation has finished. No tool call may follow it.
- Use `kind="dashboard"` for the verification panel and `kind="table"` for the export
  manifest. Use `capabilities="resize,sendPrompt"` only when a sendPrompt target is wired.
- Only host theme tokens in the `--mw-*` namespace, with no fallback values and no fixed
  light or dark palette.
- Put the dataset in `<mavis-data>` blocks and read it in the script from
  `window.__mavisData`. Never rebuild the data from DOM text or embed it twice.
- Show the unit system and the coordinate system exactly as the flow reported them. Never
  convert, infer or add units.
- Render `null` as an em dash and exclude it from every comparison.
- Keep filtering, sorting and toggling in local script. Use `window.mavis.sendPrompt()` only
  for a reasoning follow-up about the selected row, and carry the minimal stable identifiers.
- Every `text` and `userIntent` value must be in the conversation language. When the
  conversation is in Chinese, both are Chinese.
- Provide a `<mavis-fallback>` that states the same conclusion as the panel, including the
  blocking and needs-confirmation items with their measured values and evidence sources.

## States

- Working: the populated state described above.
- Loading: KPI placeholders show `--`, the distribution bars and the table body stay empty,
  and the surrounding layout does not move.
- Empty: no checks means the flow produced nothing - keep the skeleton and state in one centered
  line that no verification record exists. Never render zeros as if they were results.
- Error: keep the layout and show one short inline message where the data would be. The business
  Skill's text result still carries the conclusion.
- Permission or authentication: when the CAD engine is not connected or not authorised, say so
  inline and treat every check as `not_run`. A blocked or unauthorised engine must never
  render as a pass.
- No visual value: fewer than four checks, all passing, or a result that is still an ungraded
  estimate - keep the text.

## Boundaries

- Do not place credentials, file system secrets or raw internal error text in the Widget.
- Do not restate the whole modelling report in the Widget. The panel carries the verification
  result; the text response carries the objective, assumptions, method, exports and limitations.
- The panel is a result, not progress narration.
- This Skill renders only what `aerospace-3d-modeling` produced. Aerodynamic, structural and
  thermal results stay with `aerospace-3d-analysis`.
