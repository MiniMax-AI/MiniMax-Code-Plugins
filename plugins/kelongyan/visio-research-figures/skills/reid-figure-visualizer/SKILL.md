---
name: reid-figure-visualizer
description: Renders the print-fit check for a ReID research figure as an interactive card — given a figure canvas and its block font/line sizes, show the scale factor, the resulting printed font size and line weight at IEEE single-column (3.5 in) or double-column (7.0 in) width, and whether every threshold passes before the figure is sent to Visio. Use after a ReID figure specification has been produced and the author needs to confirm the layout survives the print target.
---

# ReID figure print-fit visualizer

Companion to the `reid-figure` business Skill. It does not draw figures and does not
call Visio. It visualizes one decision that comes out of the business flow: **will
this figure still be legible after it is scaled into the print column?**

## What this consumes

Only the structured result that the business flow already produced. Read
`references/data-schema.json` for the exact shape.

Required input is the figure specification the business Skill assembled:

- `figure.canvas.width_in` / `figure.canvas.height_in` — the canvas the blocks were laid out on
- `figure.blocks[].style.font_size_pt` — the label font size of each block
- `figure.blocks[].style.stroke_width_pt` — the border weight of each block
- `targets[].width_in` — the print columns to test against (IEEE single 3.5 in, double 7.0 in)
- `thresholds.min_font_pt` / `thresholds.min_line_pt` — the legibility floor

Never re-derive the specification by re-reading the method description, never call the
MCP server again for values the business flow already returned, and never invent a
canvas size that the business flow did not produce. If the specification is missing a
field, say which one and stop — do not guess a value that would change the verdict.

## How to use it

1. Produce the business result first. The `reid-figure` Skill owns the whole
   method-to-figure workflow and stays the single source of truth for the
   specification.
2. Read `references/genui-widget/SKILL.md` and its linked references before writing
   any Widget. That foundation owns the DSL, the `--mw-*` token contract, the
   security constraints, the data rules and the interaction rules.
3. Read `references/components.md` for the print-fit component recipe, and
   `references/examples.md` for one complete, valid Widget built from that recipe.
4. Decide whether a card adds anything at all:
   - **Render the card** when the user is choosing or confirming a print target and
     the thresholds decide the outcome.
   - **Keep the text answer** when the user only wants the verdict in one line, when
     the figure has no blocks yet, or when the specification is incomplete. A card
     that shows a single number is worse than the sentence.
5. Emit exactly one final `<mavis-widget>` in the last assistant message, after
   every other tool call has finished. Do not call a tool after emitting it.

## Component recipe

Use the **print-fit checker** recipe in `references/components.md`. It is an
`interactive` kind Widget: the target column and the base font size are local
controls, and the scale factor, the resulting printed font size, the resulting line
weight, the resulting height and the pass/fail verdict recompute locally.

The Widget is `kind="interactive"`, so **Chart.js is not available**. Use CSS and
inline SVG only. A `new Chart(...)` call throws in this kind. The recipe deliberately
avoids charting the per-block sizes: the result is a small parameter readout and a
threshold checklist, not a data series.

## Interaction boundary

- Target column, base font size and base canvas width are **local** controls. They
  recompute inside the iframe; they never round-trip to the model.
- `window.mavis.sendPrompt` is reserved for one thing: asking the Agent to render the
  figure with the parameters currently on screen. That action carries the current
  target id, the base font size and the canvas size as `selectedData`.
- Both the `text` and the `userIntent` of that action must be written in the
  conversation language. When the conversation is Chinese, both are Chinese.

## States

- **Working**: the readout and the checklist reflect the incoming specification.
- **Loading**: keep the frame, show `--` in the numeric readouts.
- **Empty**: no figure specification yet. Keep the frame and state that the figure
  must be specified first; do not show a verdict.
- **Error**: the business flow failed. Keep the frame and show one short inline line;
  never surface a raw internal error or a stack trace.
- **Auth**: this recipe needs no credentials. If a GitHub App connection is involved in
  checking a method against its released code, say so in the caption instead of
  silently pretending the check happened.
- **Text fallback**: `<mavis-fallback>` carries the verdict, the scale factor, the
  printed font size and the printed line weight as plain text, so the answer survives
  a failed render.

## Provenance and privacy

Keep stable identifiers (`figure.id`, `target.id`, `block.id`) in the Widget data so a
follow-up refers to the exact source row. Never place credentials, tokens, local
absolute paths or repository secrets into the Widget data or into a `sendPrompt`
payload.
