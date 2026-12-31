---
name: reid-figure
description: Draw publication-ready architecture and pipeline figures for deep-learning papers (person re-identification focus) with Microsoft Visio, exporting .vsdx source plus LaTeX-ready SVG and 300/600 dpi PNG. Use when the user asks to draw, plot, or make a network diagram, training pipeline, ablation schematic, or comparison figure for a research paper, especially in the ReID / person re-identification / metric learning domain.
---

# ReID research figures with Visio

Build paper-grade figures for deep-learning work, with person re-identification
as the default domain vocabulary.

## When this applies

- "帮我画一下这个 ReID 网络的结构图" / "把这个 pipeline 画成论文插图"
- Ablation schematics, training-stage figures, loss-flow diagrams
- Any figure that must survive LaTeX/Word submission (vector, correct fonts, no
  Visio default 3-D chrome)

## Workflow

### 1. Extract the figure spec before drawing anything

Collect from the user (or infer from their method description) — never guess a
missing architectural component, because a wrong block in the figure is a wrong
claim in the paper:

- **Blocks** in pipeline order: input/crop → backbone → neck → head branches →
  loss → inference. Common ReID vocabulary:
  - backbone: `ResNet-50`, `ConvNeXt-B`, `ViT-B/16`, `Swin-T`, `OSNet`
  - neck: `GeM Pooling`, `BN Neck`, `AA Pooling`
  - head: `ID Head (classification)`, `Metric Head`, `BNNeck`, `PCB / Part-based`,
    `Stripe`, `Attention Pooling`, `Transformer`, `Camera Style`
  - loss: `CE + Triplet`, `Circle Loss`, `ArcFace`, `Batch-hard mining`
  - data: `Market-1501`, `DukeMTMC-reID`, `CUHK03`, `Random Erasing`, `RandomFlip`
- **Connectors** and their direction. Flag which connections are *training only*
  (dashed) versus *inference only* — this distinction carries the whole point of
  many ReID pipeline figures.
- **Groups/brackets**: which blocks belong to which stage (e.g. "Backbone", "Metric
  learning branch"). Mark them with an `annotations` entry, not a filled block.

### 2. Fix the canvas and the print target first

Decide the submission format before laying out coordinates:

| Target | Canvas width | Font | Export |
|---|---|---|---|
| IEEE single column | 3.5 in | 8–9 pt | SVG (LaTeX) + PNG 600 dpi |
| IEEE double column | 7.0 in | 9–10 pt | SVG (LaTeX) + PNG 600 dpi |
| Word / slides | 6.0 in | 10–12 pt | PNG 300 dpi + SVG |

Canvas height follows the content, usually 2.0–4.5 in. A figure wider than
7 in or taller than 5 in will not fit a printed page — tell the user instead of
producing something unusable.

The canvas width above is the width you *draw* on. The print column it is scaled
into may be narrower, and the type shrinks with it — see step 8.

### 3. Lay out in inches, top-left origin

Coordinates are inches with **y growing downward** (same convention as SVG/PNG).
Keep a consistent grid:

- block height: 0.45–0.6 in for a single line, +0.18 in per extra text line
- block width: size to the text, roughly 0.085 in per character at 9 pt
- horizontal gap between blocks: 0.35–0.5 in (room for the connector and its label)
- vertical gap between rows: 0.3–0.4 in
- margin from the canvas edge: at least 0.2 in

Read a block's text as a short label, not a sentence. `ResNet-50 (B3)` beats
`ResNet-50 with bottleneck block 3`.

### 4. Choose the palette

Use a colorblind-safe, grayscale-printable set. A proven 5-colour set:

| Role | Fill | Stroke | Text |
|---|---|---|---|
| input / data | `#EAF2F8` | `#5D6D7E` | `#1B2631` |
| backbone | `#D6EAF8` | `#2874A6` | `#1B2631` |
| head / classifier | `#FCF3CF` | `#B7950B` | `#1B2631` |
| metric branch | `#E8DAEF` | `#7D3C98` | `#1B2631` |
| loss / supervision | `#FADBD8` | `#B03A2E` | `#1B2631` |
| inference / output | `#D5F5E3` | `#1E8449` | `#1B2631` |

Keep fills light and strokes saturated, so the figure survives both colour
printing and a grayscale photocopy. Never rely on colour alone to distinguish
branches — pair it with a label.

### 5. Call the tool

```
mcp__visio-figures__visio_create_figure
```

with `blocks` (id, label, x, y, w, h, fill, stroke, optional shape/text_color),
`edges` (from, to, label, dashed, orthogonal), `annotations` for captions and
stage brackets, `canvas`, and `png_dpi`.

Always set `basename` to a meaningful snake_case name (`reid_pipeline_overview`)
and `out_dir` to the user's project figure folder when one exists — never write
into the plugin's own directory. `out_dir` is required in practice: the fallback
is the Plugin data directory, not your working folder.

### 6. Verify the result, do not assume it

After the call returns, confirm the exports exist and look right:

- `.svg` — the LaTeX target: `\includegraphics[width=\linewidth]{fig.svg}`
- `.png` at 300/600 dpi — the fallback for Word and for journals that reject SVG
- `.vsdx` — the editable source, kept for the camera-ready revision

Read back the PNG dimensions when the DPI matters, and check the figure visually
for text overflow, overlapping blocks, and clipped labels. Visio word-wraps text
at the fixed font size and never shrinks the text or grows the box, so a label
that is too long wraps onto extra lines and spills below the border — widen the
block or shorten the label instead.

Always pass `out_dir` explicitly. Without it the tool writes into the Plugin's own
data directory, which is not where a paper figure belongs.

### 7. Write the LaTeX caption

Provide a caption that stands alone, since figures are read out of context:

> Figure 2. Overview of our ReID pipeline. The backbone extracts shared features,
> which feed the classification head and the metric-learning branch in parallel;
> the dashed connection exists only during training.

### 8. Check the print fit, and when to hand it to the Visualizer

Scaling a figure into a print column shrinks its type. A 9 pt label on a 7.0 in
canvas becomes 4.5 pt in a 3.5 in single column — unreadable in print. This is
arithmetic, so compute it rather than eyeballing it:

```
scale        = target_column_width_in / canvas.width_in
printed_font = smallest block font_size_pt * scale
printed_line = smallest block stroke_width_pt * scale
```

If `printed_font < 6 pt` or `printed_line < 0.5 pt`, raise the font size or narrow
the canvas **before** rendering.

When the user is choosing between print targets or wants to see the effect of a
font-size or canvas-width change, hand the finished specification to the
`visio-research-figures:reid-figure-visualizer` Skill and let it render the
print-fit card. Keep the arithmetic above as the text-only path: when the user only
wants the verdict in one sentence, state it directly instead of producing a card.
The Visualizer never draws the figure and never calls Visio — this Skill remains the
single source of truth for the specification.

## Publication conventions to enforce

- Font: Times New Roman, 8–10 pt at final printed size — never below 6 pt.
- Line weight: 0.75–1 pt for box borders, 1–1.5 pt for connectors.
- No shadows, no 3-D bevels, no gradient fills, no drop shadows on text.
- Align blocks to a shared grid; keep gaps uniform between blocks of one stage.
- Arrowheads on every directional connector; use `dashed: true` only for a
  meaningful distinction (e.g. training-only path), and state it in the caption.
- Label in the diagram only what a reader needs; move detail to the caption.
- Never use Visio's default stencil colours — they are not grayscale-safe.

## Using the GitHub App

When the figure documents a specific repository (method code, dataset split,
config file), connect the GitHub App and read the actual source instead of
recalling architecture from memory: check the model's `__init__.py` or the
`forward()` to confirm block order and branch names. A figure that contradicts
the released code is worse than no figure.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Tool returns `Visio automation failed` | Visio not installed, or a modal dialog is blocking | Confirm `VISIO.EXE` exists; close any open Visio window with an unsaved document |
| Tool hangs | A Visio document with unsaved changes is waiting for a save prompt | Close stray Visio processes; the bundled script already sets `Saved = $true` before closing |
| PNG is blurry when pasted | Export DPI too low | Re-export with `png_dpi: 600`, or use the SVG |
| Labels overflow their boxes | Text wraps to more lines than the box height allows | Shorten the label or make the block taller; Visio wraps but never shrinks text |
| Font in SVG is not Times New Roman | The font is not installed on this machine | Fall back to an installed serif font and say so |
