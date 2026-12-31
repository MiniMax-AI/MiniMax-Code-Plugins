# Visio Research Figures

Draw publication-ready architecture and pipeline figures for deep-learning papers with
Microsoft Visio, and export them as editable `.vsdx` source plus LaTeX-ready SVG and
300/600 dpi PNG.

The plugin exists because paper figures are usually produced in a general-purpose
drawing tool and then fight the paper at the very last step: the type is too small
after the venue scales the figure into a column, the fonts are not the ones the
journal expects, or the connectors collapse into a single arrowhead. This plugin
renders through Visio — so the figure stays a real Visio drawing you can keep editing
for the camera-ready revision — and it checks the print fit before you render.

## Try it

```text
帮我用 Visio 画一张行人重识别模型的整体结构图，导出 SVG 和 600 dpi PNG
```

A second, complementary prompt:

```text
这个消融实验流程画成论文插图，先检查缩到 IEEE 单栏后字号还够不够读
```

## What you get

- **`reid-figure` skill** — the workflow for turning a method description into a
  figure: the ReID component vocabulary (backbone, neck, BNNeck, part-based heads,
  triplet and metric losses), the single-column versus double-column layout table,
  a colourblind-safe and grayscale-printable palette, and the conventions a
  reviewer will check.
- **`reid-figure-visualizer` skill** — a print-fit check rendered as an interactive
  card. It shows the scale factor, the resulting printed font size and line weight,
  and a pass/fail verdict against the legibility floor, so you can fix the layout
  before spending a render on it.
- **`visio-figures` MCP server** — three tools:
  - `visio_create_figure` — build a figure from a declarative block/connector
    specification and write `.vsdx`, `.svg` and `.png`;
  - `visio_export_figure` — re-export an existing `.vsdx`, for example after you
    edited it by hand;
  - `visio_list_stencils` — list the Visio shape libraries installed on the machine.

Example output: a ReID dual-branch pipeline as an editable Visio drawing, a vector
SVG that LaTeX can include directly, and a 300 dpi PNG fallback.

## Requirements

- **Windows 10 or 11.** The renderer drives Microsoft Visio through COM automation,
  which is Windows-only.
- **Microsoft Visio installed.** Any current desktop version with COM automation
  registered. Verify with `VISIO.EXE` in `C:\Program Files\Microsoft Office\`.
- **Node.js on `PATH`** (version 18 or newer). The MCP server is a dependency-free
  Node script; it shells out to Windows PowerShell, which ships with Windows, for
  the Visio COM calls.
- **No account, no paid service, no network access.** Everything runs locally.

## Data and network

- **No network requests.** The plugin does not call any remote service; the MCP
  server talks only to the local Visio instance.
- **No credentials** are required, read, or stored.
- **Data stays on your machine.** The figure specification, the Visio drawing and
  the exported files are written to the directory you pass as `out_dir`. When you
  omit it, files land in the plugin's own data directory.
- **No telemetry.**

## Compatibility note

Installing this package directly from GitHub gives you the **Skills and the MCP
server**. The MiniMax-specific declarations — the GitHub App connector, the
`figure-reviewer` subagent, the icon and dark icon, the display name, the category
and the example queries — live in `.minimax-plugin/plugin.json` and apply when the
package is installed as a MiniMax Code plugin rather than as a portable package.
The App and the subagent are not portable capabilities, so they are absent for
installers who only take the portable `plugin.json`.

## Skills

| Skill | Purpose |
| --- | --- |
| `reid-figure` | Method-to-figure workflow, layout conventions, palette, export rules |
| `reid-figure-visualizer` | Print-fit check rendered as an interactive card |

## License

Apache-2.0. See `LICENSE`.
