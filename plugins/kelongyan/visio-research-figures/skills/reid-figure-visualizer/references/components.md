# Component recipes

Domain-specific recipes for the ReID figure plugin. The generic foundations in
`references/genui-widget/` still apply in full; these recipes only specialise them.

---

## Recipe: print-fit checker

### Business question

> Will this figure still be legible after it is scaled into the print column?

The author lays a figure out on a canvas of their own choosing (often 7.0 in wide for
comfort), then the venue scales it into a single column (3.5 in) or a double column
(7.0 in). Scaling **down** shrinks the type. A 9 pt label on a 7.0 in canvas becomes
4.5 pt in a single column, which is unreadable in print. This recipe answers that
before the figure reaches Visio, where the mistake is expensive to undo.

### Selection rule

Render this recipe when **all** of the following hold:

- the business flow has already produced a figure specification (see
  `references/data-schema.json`);
- the user is choosing or confirming a print target, or asking whether the current
  layout survives one;
- at least one `targets[]` entry is present.

Keep the plain-text answer when the user only wants the verdict in one sentence, when
`figure.blocks` is empty, or when `targets` is missing. A card that shows one number
is worse than the sentence.

### Required input fields

| Field | Used for | Null policy |
|---|---|---|
| `figure.canvas.width_in` | scale denominator | required; a missing value is an error, do not substitute a default |
| `figure.canvas.height_in` | printed height | required |
| `figure.blocks[].style.font_size_pt` | smallest printed font | `null` or absent means the block carries no text; skip it in the font check |
| `figure.blocks[].style.stroke_width_pt` | smallest printed line weight | `null` or absent means the block has no border; skip it in the line check |
| `targets[].id` / `.label` / `.width_in` | the selectable print targets | `width_in` required |
| `targets[].max_height_in` | page-height check | optional; when absent the height check is reported as not applicable |
| `thresholds.min_font_pt` | font legibility floor | required |
| `thresholds.min_line_pt` | line legibility floor | required |

Provenance: every field comes from the figure specification assembled by the
`reid-figure` business flow. The Widget recomputes from those values only; it never
calls Visio and never re-derives a canvas size.

### Derived values

For a selected target with column width `W` and a canvas of width `CW`:

```
scale        = W / CW
printed_font = min(font_size_pt of blocks with text) * scale
printed_line = min(stroke_width_pt of blocks with a border) * scale
printed_h_in = canvas.height_in * scale
```

Three independent checks, each pass/fail:

1. `printed_font >= thresholds.min_font_pt`
2. `printed_line >= thresholds.min_line_pt`
3. `printed_h_in <= targets[].max_height_in` (only when that target defines it)

The verdict is the conjunction of the applicable checks. Report every failing check,
not only the first.

### Widget kind and layout

`kind="interactive"`. **Chart.js is not injected for this kind** — use CSS and inline
SVG only, and never call `new Chart(...)`.

Layout, top to bottom:

1. Figure identity line: title or id, plus the canvas size and the block count.
2. Control row: the print target as a segmented control, and the base font size as a
   range input. Both are local.
3. Readout row: scale factor, printed font size, printed line weight, printed height.
   These are the numbers the author acts on, so they are visible text, not tooltips.
4. Verdict line: one sentence stating pass or fail and which checks failed.
5. Check list: one row per check with its measured value and its threshold.
6. Action row: one `sendPrompt` action that renders the figure with the current
   parameters.

### Local interactions

- Switching the print target recomputes scale, the three readouts, the verdict and the
  check list. No model round-trip.
- Moving the base font size recomputes the same values. It models "what if I set the
  smallest label to 10 pt instead of 9 pt".
- The canvas width control recomputes the scale. It models "what if I widen the
  canvas instead of shrinking the type".
- Every numeric readout is rounded for display; the underlying computation keeps full
  precision.

### Reasoning follow-up

One `sendPrompt` action, bound to the render button. Payload carries only the stable
identifiers and the current parameter values:

```json
{
  "figureId": "reid_pipeline_demo",
  "targetId": "ieee-single",
  "targetWidthIn": 3.5,
  "canvasWidthIn": 7.0,
  "baseFontPt": 9,
  "printedFontPt": 4.5,
  "verdict": "fail"
}
```

The `text` and the `userIntent` are written in the conversation language.

### States

- **Working**: readouts and check list reflect the incoming specification.
- **Loading**: same frame, `--` in the numeric readouts, controls disabled.
- **Empty**: no figure specification. Keep the frame, state that the figure must be
  specified before the print fit can be checked, show no verdict.
- **Error**: the business flow failed. Keep the frame, one short inline line, no raw
  internal error text.
- **Auth**: no credentials are needed for this recipe. If the method was verified
  against a repository through the GitHub App, say so in the figure caption rather than
  implying the check ran inside the card.
- **Text fallback**: the fallback carries the verdict, the scale, the printed font size
  and the printed line weight as plain text.

### Text fallback content

The fallback answers the business question without the card: the selected target, the
scale, the printed font size, the printed line weight, the printed height, the verdict,
and the list of failed checks.
